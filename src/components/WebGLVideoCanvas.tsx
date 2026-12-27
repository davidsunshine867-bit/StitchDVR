import React, { useEffect, useRef, useState } from "react";
import {
  VideoShaderSettings,
  SplitScreenState,
  ChannelMode,
  hexToRgb01,
  areSettingsNeutral,
} from "../videoAdjustments";
import { reportDiagnostic } from "../diagnostics";

export interface FastFlowRuntimeStats {
  active: boolean;
  outputFps: number | null;
  sourceFps: number | null;
  error?: string | null;
}

export interface WebGLPresenterStats {
  active: boolean;
  passthroughOnly: boolean;
  surfaceBypassed: boolean;
  bypassReason: string | null;
  texUploads: number;
  vfcUploads: number;
  rafFallbackUploads: number;
  vfcCallbacks: number;
  rafDraws: number;
  passthroughDraws: number;
  heartbeatDraws: number;
  skippedNeutralReturns: number;
  texSubImageUsed: boolean;
  unpackFlipY: boolean;
  canvasW: number;
  canvasH: number;
  contextLostCount: number;
  contextRestoredCount: number;
  uploadP50Ms: number | null;
  uploadP95Ms: number | null;
  uploadMaxMs: number | null;
  uploadSampleCount: number;
  forceNativeBypassed: boolean;
  lastUploadPerfMs: number;
  lastDrawPerfMs: number;
  lastDrawSource: string;
}

interface WebGLVideoCanvasProps {
  sourceElement: HTMLVideoElement | HTMLImageElement | null;
  isPhoto: boolean;
  isPlaying: boolean;
  mediaKey: string;
  settings: VideoShaderSettings;
  splitScreen: SplitScreenState;
  isOriginalBypass: boolean;
  rotation: number;
  zoom: number;
  zoomX?: number;
  zoomY?: number;
  pan: { x: number; y: number };
  clipPath?: string;
  onWebGLStatusChange?: (available: boolean) => void;
  onWebGLSurfaceBypassChange?: (bypassed: boolean, reason?: string) => void;
  onChangeSplitPos?: (pos: number) => void;
  hwAcceleration?: boolean;
  lowLatencyWebGL?: boolean;
  isFullscreenMode?: boolean;
  fullscreenKeepalivePresent?: boolean;
  forceNativeBypass?: boolean;
  forceNativeBypassReason?: string | null;
  onPresenterStats?: (stats: WebGLPresenterStats) => void;
  fastFlowEnabled?: boolean;
  fastFlowTargetFps?: number | null;
  onFastFlowStats?: (stats: FastFlowRuntimeStats) => void;
  beforeSourceElement?: HTMLVideoElement | null;
  afterSplitLabel?: string;
}

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  varying vec2 v_texCoord;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    v_texCoord = (a_position + 1.0) * 0.5;
  }
`;

const FRAGMENT_SHADER_SOURCE = `
  precision highp float;

  uniform sampler2D u_texture;
  uniform sampler2D u_prevTexture;
  uniform float u_flowEnabled;
  uniform float u_flowAlpha;
  uniform vec2 u_texSize;
  uniform float u_time;
  uniform float u_rotation;

  // Comparison / Bypass
  uniform float u_bypass;
  uniform float u_splitEnabled;
  uniform float u_splitAxis;
  uniform float u_splitPos;
  uniform float u_splitCompareMode;
  uniform float u_splitSwapped;
  uniform float u_hasBeforeTex;

  // Tone & Exposure
  uniform float u_brightness;
  uniform float u_contrast;
  uniform float u_exposure;
  uniform float u_highlights;
  uniform float u_shadows;
  uniform float u_whites;
  uniform float u_blacks;
  uniform float u_gamma;
  uniform float u_peakWhiteLimit;
  uniform float u_peakWhiteSoftKnee;

  // Color & WB
  uniform float u_saturation;
  uniform float u_vibrance;
  uniform float u_hue;
  uniform float u_temperature;
  uniform float u_tint;

  // Channels & Mono
  uniform float u_channelMode;
  uniform vec3 u_rgbGain;
  uniform vec3 u_monoTintColor;

  // Pro Inspection
  uniform float u_zebraEnabled;
  uniform float u_zebraThreshold;
  uniform float u_zebraAnimated;
  uniform float u_shadowCrushEnabled;
  uniform float u_shadowCrushThreshold;
  uniform float u_falseColorEnabled;
  uniform float u_focusPeakingEnabled;
  uniform float u_focusPeakingSensitivity;
  uniform vec3 u_focusPeakingColor;

  // Optical & Creative FX
  uniform float u_sharpen;
  uniform float u_blur;
  uniform float u_vignetteAmount;
  uniform float u_vignetteRadius;
  uniform float u_posterizeLevels;
  uniform float u_bwThresholdEnabled;
  uniform float u_bwThreshold;
  uniform float u_pixelateSize;
  uniform float u_invert;
  uniform float u_scanlines;
  uniform float u_chromaticAberration;

  varying vec2 v_texCoord;

  float getLum(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  vec3 rotateHue(vec3 col, float angleDeg) {
    float angle = radians(angleDeg);
    float cosA = cos(angle);
    float sinA = sin(angle);
    vec3 k = vec3(0.57735026919);
    return col * cosA + cross(k, col) * sinA + k * dot(k, col) * (1.0 - cosA);
  }

  vec3 falseColorRamp(float l) {
    // Studio IRE exposure map
    if (l < 0.07) return vec3(0.32, 0.05, 0.55);       // Crushed blacks: purple
    if (l < 0.18) return vec3(0.05, 0.25, 0.90);       // Deep shadows: blue
    if (l < 0.36) return vec3(0.05, 0.72, 0.88);       // Under-midtones: cyan
    if (l < 0.47) return vec3(0.16, 0.78, 0.28);       // Middle grey (IRE 42-48): green
    if (l < 0.56) return vec3(0.50, 0.50, 0.52);       // Neutral mid: grey
    if (l < 0.72) return vec3(0.95, 0.48, 0.68);       // Skin tones (IRE 56-72): pink
    if (l < 0.90) return vec3(0.98, 0.85, 0.12);       // High key: yellow
    return vec3(0.98, 0.12, 0.12);                     // Clipping: red
  }

  // Shader-side Y-flip allows UNPACK_FLIP_Y_WEBGL = 0 for zero-copy hardware video texture uploads on D3D11/ANGLE
  vec4 sampleTex(sampler2D tex, vec2 uvCoord) {
    return texture2D(tex, vec2(uvCoord.x, 1.0 - uvCoord.y));
  }

  vec3 sampleBlurred(vec2 uv, vec2 texel, float radius) {
    vec2 stepUv = texel * radius;
    vec3 sum = sampleTex(u_texture, uv).rgb * 0.227027;
    sum += sampleTex(u_texture, clamp(uv + vec2(-stepUv.x, -stepUv.y), 0.0, 1.0)).rgb * 0.07027;
    sum += sampleTex(u_texture, clamp(uv + vec2( stepUv.x, -stepUv.y), 0.0, 1.0)).rgb * 0.07027;
    sum += sampleTex(u_texture, clamp(uv + vec2(-stepUv.x,  stepUv.y), 0.0, 1.0)).rgb * 0.07027;
    sum += sampleTex(u_texture, clamp(uv + vec2( stepUv.x,  stepUv.y), 0.0, 1.0)).rgb * 0.07027;
    sum += sampleTex(u_texture, clamp(uv + vec2(-stepUv.x, 0.0), 0.0, 1.0)).rgb * 0.12302;
    sum += sampleTex(u_texture, clamp(uv + vec2( stepUv.x, 0.0), 0.0, 1.0)).rgb * 0.12302;
    sum += sampleTex(u_texture, clamp(uv + vec2(0.0, -stepUv.y), 0.0, 1.0)).rgb * 0.12302;
    sum += sampleTex(u_texture, clamp(uv + vec2(0.0,  stepUv.y), 0.0, 1.0)).rgb * 0.12302;
    return sum;
  }

  vec3 sampleFlowFrame(vec2 uv, vec2 texel) {
    vec3 currC = sampleTex(u_texture, uv).rgb;
    if (u_flowEnabled < 0.5) {
      return currC;
    }

    vec3 prevC = sampleTex(u_prevTexture, uv).rgb;
    float alpha = clamp(u_flowAlpha, 0.0, 1.0);
    vec2 stepUv = texel * 2.5;

    float cL = getLum(sampleTex(u_texture, clamp(uv - vec2(stepUv.x, 0.0), 0.0, 1.0)).rgb);
    float cR = getLum(sampleTex(u_texture, clamp(uv + vec2(stepUv.x, 0.0), 0.0, 1.0)).rgb);
    float cD = getLum(sampleTex(u_texture, clamp(uv - vec2(0.0, stepUv.y), 0.0, 1.0)).rgb);
    float cU = getLum(sampleTex(u_texture, clamp(uv + vec2(0.0, stepUv.y), 0.0, 1.0)).rgb);

    float pL = getLum(sampleTex(u_prevTexture, clamp(uv - vec2(stepUv.x, 0.0), 0.0, 1.0)).rgb);
    float pR = getLum(sampleTex(u_prevTexture, clamp(uv + vec2(stepUv.x, 0.0), 0.0, 1.0)).rgb);
    float pD = getLum(sampleTex(u_prevTexture, clamp(uv - vec2(0.0, stepUv.y), 0.0, 1.0)).rgb);
    float pU = getLum(sampleTex(u_prevTexture, clamp(uv + vec2(0.0, stepUv.y), 0.0, 1.0)).rgb);

    float ix = ((cR - cL) + (pR - pL)) * 0.25;
    float iy = ((cU - cD) + (pU - pD)) * 0.25;
    float it = getLum(currC) - getLum(prevC);

    // Scene-cut guard: avoid ghosting across hard edits or flash frames
    if (abs(it) > 0.36) {
      return alpha > 0.5 ? currC : prevC;
    }

    float denom = ix * ix + iy * iy + 0.04;
    vec2 velPx = clamp((-it * vec2(ix, iy)) / denom, vec2(-5.5), vec2(5.5));
    vec2 velUv = velPx * stepUv;

    vec3 warpedPrev = sampleTex(u_prevTexture, clamp(uv - velUv * alpha, 0.0, 1.0)).rgb;
    vec3 warpedCurr = sampleTex(u_texture, clamp(uv + velUv * (1.0 - alpha), 0.0, 1.0)).rgb;

    float diff = length(warpedCurr - warpedPrev);
    vec3 blended = mix(warpedPrev, warpedCurr, alpha);
    float occlusionWeight = smoothstep(0.16, 0.44, diff);
    vec3 fallbackMix = mix(prevC, currC, alpha);
    return mix(blended, fallbackMix, occlusionWeight * 0.65);
  }

  void main() {
    vec2 safeSize = max(u_texSize, vec2(1.0));
    vec2 texel = 1.0 / safeSize;

    // Raw frame (includes Fast Optical Flow when active, never stylized) for A/B & Split Screen
    vec3 rawFlowRgb = sampleFlowFrame(v_texCoord, texel);
    if (u_bypass > 0.5) {
      gl_FragColor = vec4(rawFlowRgb, 1.0);
      return;
    }

    // Screen-aligned X and Y coordinates accounting for 90/180/270 CSS rotation
    float screenX = v_texCoord.x;
    float screenY = 1.0 - v_texCoord.y;
    if (u_rotation > 45.0 && u_rotation < 135.0) {
      screenX = v_texCoord.y;
      screenY = v_texCoord.x;
    } else if (u_rotation >= 135.0 && u_rotation < 225.0) {
      screenX = 1.0 - v_texCoord.x;
      screenY = v_texCoord.y;
    } else if (u_rotation >= 225.0 && u_rotation < 315.0) {
      screenX = 1.0 - v_texCoord.y;
      screenY = 1.0 - v_texCoord.x;
    }

    float splitCoord = (u_splitAxis > 0.5) ? screenY : screenX;
    bool onBeforeSide = u_splitEnabled > 0.5 && (u_splitSwapped > 0.5 ? (splitCoord >= u_splitPos) : (splitCoord < u_splitPos));
    if (onBeforeSide && u_splitCompareMode < 0.5) {
      gl_FragColor = vec4(rawFlowRgb, 1.0);
      return;
    }

    // 1. Pixelate / Mosaic UV
    vec2 uv = v_texCoord;
    if (u_pixelateSize > 1.5) {
      vec2 grid = max(vec2(1.0), safeSize / u_pixelateSize);
      uv = (floor(uv * grid) + 0.5) / grid;
    }

    // 2. Blur & Chromatic Aberration
    vec3 color;
    if (onBeforeSide && u_splitCompareMode >= 0.5) {
      color = (u_hasBeforeTex > 0.5)
        ? sampleTex(u_prevTexture, uv).rgb
        : sampleTex(u_texture, uv).rgb;
    } else if (u_blur > 0.05) {
      color = sampleBlurred(uv, texel, u_blur);
    } else if (u_flowEnabled > 0.5 && u_pixelateSize <= 1.5) {
      color = rawFlowRgb;
    } else if (u_flowEnabled > 0.5) {
      color = sampleFlowFrame(uv, texel);
    } else {
      color = sampleTex(u_texture, uv).rgb;
    }

    if (u_chromaticAberration > 0.05) {
      vec2 dir = uv - vec2(0.5);
      float dist = length(dir);
      vec2 radial = dist > 0.001 ? (dir / dist) : vec2(1.0, 0.0);
      vec2 offset = radial * u_chromaticAberration * texel * (0.4 + dist * 1.4);
      float rCh = (u_blur > 0.05)
        ? sampleBlurred(clamp(uv + offset, 0.0, 1.0), texel, u_blur).r
        : sampleTex(u_texture, clamp(uv + offset, 0.0, 1.0)).r;
      float bCh = (u_blur > 0.05)
        ? sampleBlurred(clamp(uv - offset, 0.0, 1.0), texel, u_blur).b
        : sampleTex(u_texture, clamp(uv - offset, 0.0, 1.0)).b;
      color = vec3(rCh, color.g, bCh);
    }

    // 3. Unsharp Mask / Sharpen
    if (u_sharpen > 0.01) {
      vec3 n0 = sampleTex(u_texture, clamp(uv + vec2(-texel.x, 0.0), 0.0, 1.0)).rgb;
      vec3 n1 = sampleTex(u_texture, clamp(uv + vec2( texel.x, 0.0), 0.0, 1.0)).rgb;
      vec3 n2 = sampleTex(u_texture, clamp(uv + vec2(0.0, -texel.y), 0.0, 1.0)).rgb;
      vec3 n3 = sampleTex(u_texture, clamp(uv + vec2(0.0,  texel.y), 0.0, 1.0)).rgb;
      vec3 blurAvg = (n0 + n1 + n2 + n3) * 0.25;
      color = clamp(color + (color - blurAvg) * (u_sharpen * 1.65), 0.0, 1.0);
    }

    // 4. Exposure, White Balance (Temp / Tint) & RGB Gains
    color *= pow(2.0, u_exposure);

    if (abs(u_temperature) > 0.001 || abs(u_tint) > 0.001) {
      float tempShift = u_temperature * 0.28;
      float tintShift = u_tint * 0.24;
      color.r *= max(0.2, 1.0 + tempShift + tintShift * 0.5);
      color.g *= max(0.2, 1.0 - tintShift);
      color.b *= max(0.2, 1.0 - tempShift + tintShift * 0.5);
    }

    color *= u_rgbGain;

    // 5. Tone Adjustments: Blacks, Shadows, Highlights, Whites, Brightness, Contrast, Gamma
    float preLum = getLum(clamp(color, 0.0, 1.0));

    if (abs(u_blacks) > 0.001) {
      float blackMask = 1.0 - smoothstep(0.0, 0.28, preLum);
      color += (u_blacks * 0.18) * blackMask;
    }
    if (abs(u_shadows) > 0.001) {
      float shadowMask = 1.0 - smoothstep(0.0, 0.55, preLum);
      color += (u_shadows * 0.35) * shadowMask * (0.35 + color * 0.65);
    }
    if (abs(u_highlights) > 0.001) {
      float highMask = smoothstep(0.45, 1.0, preLum);
      color += (u_highlights * 0.38) * highMask;
    }
    if (abs(u_whites) > 0.001) {
      float whiteMask = smoothstep(0.68, 1.0, preLum);
      color += (u_whites * 0.32) * whiteMask;
    }

    // Brightness lift
    color += u_brightness * 0.42;

    // Contrast around midpoint
    float contrastFactor = max(0.05, 1.0 + u_contrast);
    color = (color - 0.5) * contrastFactor + 0.5;
    color = clamp(color, 0.0, 2.0);

    // Gamma
    if (abs(u_gamma - 1.0) > 0.005) {
      color = pow(max(color, vec3(0.0)), vec3(1.0 / max(u_gamma, 0.1)));
    }
    color = clamp(color, 0.0, 1.0);

    // 6. Hue, Vibrance, Saturation
    if (abs(u_hue) > 0.1) {
      color = clamp(rotateHue(color, u_hue), 0.0, 1.0);
    }

    if (abs(u_vibrance) > 0.001) {
      float maxC = max(color.r, max(color.g, color.b));
      float minC = min(color.r, min(color.g, color.b));
      float sat = maxC - minC;
      float vibAmt = u_vibrance * (1.0 - sat);
      float lumV = getLum(color);
      color = clamp(mix(vec3(lumV), color, max(0.0, 1.0 + vibAmt)), 0.0, 1.0);
    }

    if (abs(u_saturation) > 0.001) {
      float lumS = getLum(color);
      color = clamp(mix(vec3(lumS), color, max(0.0, 1.0 + u_saturation)), 0.0, 1.0);
    }

    // 7. Peak White Limiter (critical for Dark / baby-safe mode)
    if (u_peakWhiteLimit < 0.995) {
      float lim = max(0.05, u_peakWhiteLimit);
      float peakCh = max(color.r, max(color.g, color.b));
      if (u_peakWhiteSoftKnee > 0.5) {
        if (peakCh > 0.0001) {
          float mapped = lim * (1.0 - exp(-peakCh / lim));
          color *= (mapped / peakCh);
        }
      } else {
        if (peakCh > lim) {
          color *= (lim / peakCh);
        }
      }
      color = min(color, vec3(lim));
    }

    // 8. Channel Isolation & Monochrome
    float lum = getLum(color);
    if (u_channelMode > 0.5 && u_channelMode < 1.5) {
      color = vec3(lum); // All Greyscale
    } else if (u_channelMode >= 1.5 && u_channelMode < 2.5) {
      color = vec3(lum, 0.0, 0.0); // All Red
    } else if (u_channelMode >= 2.5 && u_channelMode < 3.5) {
      color = vec3(0.0, lum, 0.0); // All Green
    } else if (u_channelMode >= 3.5 && u_channelMode < 4.5) {
      color = vec3(0.0, 0.0, lum); // All Blue
    } else if (u_channelMode >= 4.5 && u_channelMode < 5.5) {
      color = vec3(color.r); // Red-Only Channel
    } else if (u_channelMode >= 5.5 && u_channelMode < 6.5) {
      color = vec3(color.g); // Green-Only Channel
    } else if (u_channelMode >= 6.5 && u_channelMode < 7.5) {
      color = vec3(color.b); // Blue-Only Channel
    } else if (u_channelMode >= 7.5) {
      color = clamp(lum * u_monoTintColor * 1.15, 0.0, 1.0); // Custom Monochrome Tint
    }

    // 9. Posterize, High-Contrast B&W Threshold, Invert, Scanlines, Vignette
    if (u_posterizeLevels >= 2.0) {
      float lv = u_posterizeLevels - 1.0;
      color = floor(color * lv + 0.5) / lv;
    }

    if (u_bwThresholdEnabled > 0.5) {
      float bwLum = getLum(color);
      color = vec3(step(u_bwThreshold, bwLum));
    }

    if (u_invert > 0.5) {
      color = 1.0 - color;
    }

    if (u_scanlines > 0.01) {
      float scan = 0.5 + 0.5 * sin(uv.y * safeSize.y * 3.14159265);
      color *= mix(1.0, 0.35 + 0.65 * scan, u_scanlines);
    }

    if (u_vignetteAmount > 0.01) {
      float d = distance(uv, vec2(0.5));
      float vig = smoothstep(u_vignetteRadius, max(0.01, u_vignetteRadius - 0.55), d);
      color *= mix(1.0, vig, u_vignetteAmount);
    }

    // 10. Pro Inspection Overlays (evaluated on graded output)
    float gradedLum = getLum(color);

    if (u_falseColorEnabled > 0.5) {
      color = falseColorRamp(gradedLum);
    }

    if (u_focusPeakingEnabled > 0.5) {
      float tl = getLum(sampleTex(u_texture, clamp(uv + vec2(-texel.x,  texel.y), 0.0, 1.0)).rgb);
      float tc = getLum(sampleTex(u_texture, clamp(uv + vec2(     0.0,  texel.y), 0.0, 1.0)).rgb);
      float tr = getLum(sampleTex(u_texture, clamp(uv + vec2( texel.x,  texel.y), 0.0, 1.0)).rgb);
      float ml = getLum(sampleTex(u_texture, clamp(uv + vec2(-texel.x,      0.0), 0.0, 1.0)).rgb);
      float mr = getLum(sampleTex(u_texture, clamp(uv + vec2( texel.x,      0.0), 0.0, 1.0)).rgb);
      float bl = getLum(sampleTex(u_texture, clamp(uv + vec2(-texel.x, -texel.y), 0.0, 1.0)).rgb);
      float bc = getLum(sampleTex(u_texture, clamp(uv + vec2(     0.0, -texel.y), 0.0, 1.0)).rgb);
      float br = getLum(sampleTex(u_texture, clamp(uv + vec2( texel.x, -texel.y), 0.0, 1.0)).rgb);

      float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
      float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
      float edgeMag = sqrt(gx * gx + gy * gy);
      float peakThresh = mix(0.75, 0.08, clamp(u_focusPeakingSensitivity, 0.0, 1.0));
      float peakAlpha = smoothstep(peakThresh, peakThresh + 0.18, edgeMag);
      color = mix(color, u_focusPeakingColor, peakAlpha * 0.92);
    }

    if (u_shadowCrushEnabled > 0.5 && gradedLum <= u_shadowCrushThreshold) {
      color = mix(color, vec3(0.02, 0.72, 1.0), 0.80);
    }

    if (u_zebraEnabled > 0.5 && gradedLum >= u_zebraThreshold) {
      float phase = u_zebraAnimated > 0.5 ? (u_time * 9.0) : 0.0;
      float stripe = step(0.0, sin((gl_FragCoord.x + gl_FragCoord.y) * 0.42 - phase));
      vec3 zebraCol = mix(vec3(0.08, 0.08, 0.08), vec3(1.0, 0.92, 0.25), stripe);
      color = mix(color, zebraCol, 0.85);
    }

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }
`;

function mapChannelModeToFloat(mode: ChannelMode): number {
  switch (mode) {
    case "greyscale":
      return 1.0;
    case "all_red":
      return 2.0;
    case "all_green":
      return 3.0;
    case "all_blue":
      return 4.0;
    case "red_only":
      return 5.0;
    case "green_only":
      return 6.0;
    case "blue_only":
      return 7.0;
    case "mono_tint":
      return 8.0;
    default:
      return 0.0;
  }
}

export const WebGLVideoCanvas: React.FC<WebGLVideoCanvasProps> = ({
  sourceElement,
  isPhoto,
  isPlaying,
  mediaKey,
  settings,
  splitScreen,
  isOriginalBypass,
  rotation,
  zoom,
  zoomX,
  zoomY,
  pan,
  clipPath,
  onWebGLStatusChange,
  onWebGLSurfaceBypassChange,
  onChangeSplitPos,
  hwAcceleration = true,
  lowLatencyWebGL = true,
  isFullscreenMode = false,
  fullscreenKeepalivePresent = false,
  forceNativeBypass = false,
  forceNativeBypassReason = null,
  onPresenterStats,
  fastFlowEnabled = false,
  fastFlowTargetFps = null,
  onFastFlowStats,
  beforeSourceElement = null,
  afterSplitLabel,
}) => {
  void isFullscreenMode;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const glRef = useRef<WebGLRenderingContext | null>(null);
  const programRef = useRef<WebGLProgram | null>(null);
  const textureRef = useRef<WebGLTexture | null>(null);
  const prevTextureRef = useRef<WebGLTexture | null>(null);
  const hasPrevFrameRef = useRef<boolean>(false);
  const lastFrameUploadPerfRef = useRef<number>(0);
  const smoothedSourceIntervalMsRef = useRef<number>(33.33);
  const flowSampleTimesRef = useRef<number[]>([]);
  const lastFlowStatsEmitRef = useRef<number>(0);
  const uniformsRef = useRef<Record<string, WebGLUniformLocation | null>>({});
  const maxTexSizeRef = useRef<number>(4096);
  const hasUploadedTextureRef = useRef<boolean>(false);
  const hasCheckedInitialUploadErrRef = useRef<boolean>(false);
  const lastMediaKeyRef = useRef<string>("");
  const lastVideoTimeRef = useRef<number>(-1);
  const lastPresentedFramesRef = useRef<number>(-1);
  const vfcActiveRef = useRef<boolean>(false);
  const lastVfcPerfMsRef = useRef<number>(0);
  const lastViewportDimsRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const splitScreenRef = useRef(splitScreen);
  splitScreenRef.current = splitScreen;
  const bypassRef = useRef(isOriginalBypass);
  bypassRef.current = isOriginalBypass;
  const rotationRef = useRef(rotation);
  rotationRef.current = rotation;
  const sourceRef = useRef(sourceElement);
  sourceRef.current = sourceElement;
  const beforeSourceRef = useRef<HTMLVideoElement | null>(beforeSourceElement);
  beforeSourceRef.current = beforeSourceElement ?? null;
  const lastBeforeVideoTimeRef = useRef<number>(-1);
  const onSurfaceBypassRef = useRef(onWebGLSurfaceBypassChange);
  onSurfaceBypassRef.current = onWebGLSurfaceBypassChange;
  const hwAccelRef = useRef(hwAcceleration);
  hwAccelRef.current = hwAcceleration;
  const fastFlowEnabledRef = useRef(Boolean(fastFlowEnabled && !isPhoto));
  fastFlowEnabledRef.current = Boolean(fastFlowEnabled && !isPhoto);
  const fastFlowTargetFpsRef = useRef<number | null>(fastFlowTargetFps ?? null);
  fastFlowTargetFpsRef.current = fastFlowTargetFps ?? null;
  const passthroughGuardRef = useRef<boolean>(Boolean(fullscreenKeepalivePresent && !isPhoto));
  passthroughGuardRef.current = Boolean(fullscreenKeepalivePresent && !isPhoto);
  const forceNativeBypassRef = useRef<boolean>(Boolean(forceNativeBypass && !isPhoto));
  forceNativeBypassRef.current = Boolean(forceNativeBypass && !isPhoto);
  const uploadDurationSamplesRef = useRef<number[]>([]);
  const uploadMaxMsRef = useRef<number>(0);
  const texAllocatedSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const prevTexAllocatedSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const onFastFlowStatsRef = useRef(onFastFlowStats);
  onFastFlowStatsRef.current = onFastFlowStats;

  const [webglReady, setWebglReady] = useState<boolean>(true);
  const [surfaceBlocked, setSurfaceBlocked] = useState<boolean>(false);
  const surfaceBlockedRef = useRef<boolean>(false);
  const hasVerifiedNonBlackRef = useRef<boolean>(false);
  const blackCheckCountRef = useRef<number>(0);
  const blackCheckStartMediaTimeRef = useRef<number>(-1);
  const lastBlackProbeAtRef = useRef<number>(0);
  const probe2dCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [sourceDims, setSourceDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [hasUploadedFrameOnce, setHasUploadedFrameOnce] = useState<boolean>(false);
  const [isDraggingSplit, setIsDraggingSplit] = useState<boolean>(false);
  const onPresenterStatsRef = useRef(onPresenterStats);
  onPresenterStatsRef.current = onPresenterStats;
  const presenterStatsRef = useRef<WebGLPresenterStats>({
    active: false,
    passthroughOnly: false,
    surfaceBypassed: false,
    bypassReason: null,
    texUploads: 0,
    vfcUploads: 0,
    rafFallbackUploads: 0,
    vfcCallbacks: 0,
    rafDraws: 0,
    passthroughDraws: 0,
    heartbeatDraws: 0,
    skippedNeutralReturns: 0,
    texSubImageUsed: false,
    unpackFlipY: false,
    canvasW: 0,
    canvasH: 0,
    contextLostCount: 0,
    contextRestoredCount: 0,
    uploadP50Ms: null,
    uploadP95Ms: null,
    uploadMaxMs: null,
    uploadSampleCount: 0,
    forceNativeBypassed: false,
    lastUploadPerfMs: 0,
    lastDrawPerfMs: 0,
    lastDrawSource: "init",
  });
  const computeUploadPercentiles = () => {
    const samples = uploadDurationSamplesRef.current;
    const count = samples.length;
    if (count === 0) {
      presenterStatsRef.current.uploadP50Ms = null;
      presenterStatsRef.current.uploadP95Ms = null;
      presenterStatsRef.current.uploadMaxMs = null;
      presenterStatsRef.current.uploadSampleCount = 0;
      return;
    }
    const sorted = [...samples].sort((a, b) => a - b);
    const p50 = sorted[Math.min(count - 1, Math.floor(count * 0.5))];
    const p95 = sorted[Math.min(count - 1, Math.floor(count * 0.95))];
    presenterStatsRef.current.uploadP50Ms = Math.round(p50 * 100) / 100;
    presenterStatsRef.current.uploadP95Ms = Math.round(p95 * 100) / 100;
    presenterStatsRef.current.uploadMaxMs = Math.round(uploadMaxMsRef.current * 100) / 100;
    presenterStatsRef.current.uploadSampleCount = count;
  };
  const lastPresenterEmitMsRef = useRef<number>(0);
  const emitPresenterStats = (force = false) => {
    const cb = onPresenterStatsRef.current;
    if (!cb) return;
    const now = performance.now();
    if (!force && now - lastPresenterEmitMsRef.current < 250) return;
    lastPresenterEmitMsRef.current = now;
    computeUploadPercentiles();
    cb({ ...presenterStatsRef.current });
  };

  const probeSource2D = (src: HTMLVideoElement): { ok: boolean; maxRgb: number } => {
    try {
      if (!probe2dCanvasRef.current) {
        const c = document.createElement("canvas");
        c.width = 16;
        c.height = 16;
        probe2dCanvasRef.current = c;
      }
      const c = probe2dCanvasRef.current;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx) return { ok: false, maxRgb: 0 };
      ctx.clearRect(0, 0, 16, 16);
      ctx.drawImage(src, 0, 0, 16, 16);
      const data = ctx.getImageData(0, 0, 16, 16).data;
      let maxRgb = 0;
      for (let i = 0; i < data.length; i += 4) {
        const m = Math.max(data[i], data[i + 1], data[i + 2]);
        if (m > maxRgb) maxRgb = m;
        if (maxRgb > 24) break;
      }
      return { ok: true, maxRgb };
    } catch {
      return { ok: false, maxRgb: 0 };
    }
  };

  const triggerSurfaceBypass = (reason: string) => {
    if (!surfaceBlockedRef.current) {
      surfaceBlockedRef.current = true;
      setSurfaceBlocked(true);
      presenterStatsRef.current.surfaceBypassed = true;
      presenterStatsRef.current.bypassReason = reason;
      presenterStatsRef.current.active = false;
      emitPresenterStats(true);
      onSurfaceBypassRef.current?.(true, reason);
      onFastFlowStatsRef.current?.({
        active: false,
        outputFps: null,
        sourceFps: null,
        error: reason,
      });
    }
  };

  const isNeutral = areSettingsNeutral(settings);
  const isForceNativeBypassed = Boolean(forceNativeBypass && !isPhoto);
  const fastFlowRequestedNow = Boolean(
    fastFlowEnabled && !isPhoto && isPlaying && !isForceNativeBypassed,
  );
  const passthroughGuardRequestedNow = Boolean(
    fullscreenKeepalivePresent &&
      !isPhoto &&
      isPlaying &&
      !isForceNativeBypassed &&
      isNeutral &&
      !splitScreen.enabled &&
      !fastFlowRequestedNow,
  );
  const shouldRenderCanvas =
    hwAcceleration &&
    webglReady &&
    !surfaceBlocked &&
    !isForceNativeBypassed &&
    Boolean(sourceElement) &&
    sourceDims.w > 0 &&
    sourceDims.h > 0 &&
    (!isNeutral || splitScreen.enabled || fastFlowRequestedNow || passthroughGuardRequestedNow);

  useEffect(() => {
    presenterStatsRef.current.active = shouldRenderCanvas;
    presenterStatsRef.current.passthroughOnly = passthroughGuardRequestedNow;
    presenterStatsRef.current.forceNativeBypassed = isForceNativeBypassed;
    presenterStatsRef.current.surfaceBypassed = surfaceBlocked || isForceNativeBypassed;
    if (isForceNativeBypassed) {
      presenterStatsRef.current.bypassReason =
        forceNativeBypassReason || "native-fullscreen-bypass";
    } else if (!surfaceBlocked) {
      presenterStatsRef.current.bypassReason = null;
    }
    emitPresenterStats(true);
  }, [
    shouldRenderCanvas,
    passthroughGuardRequestedNow,
    surfaceBlocked,
    isForceNativeBypassed,
    forceNativeBypassReason,
  ]);

  // Initialize WebGL context, shaders, vertex buffer, and texture once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const initGL = () => {
      // Keep WebGL inside the browser's color-managed sRGB compositor pass at all times
      // (avoid `desynchronized: true`, which triggers DXGI direct-scanout MPO plane promotion
      // in fullscreen when overlays auto-hide and causes a noticeable saturation/gamma shift).
      const baseAttrs: WebGLContextAttributes = {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: "high-performance",
      };

      const tryContext = (type: "webgl2" | "webgl", attrs: WebGLContextAttributes) => {
        try {
          return canvas.getContext(type, attrs) as WebGLRenderingContext | null;
        } catch {
          return null;
        }
      };

      const contextStartedAt = performance.now();
      const gl =
        tryContext("webgl2", baseAttrs) ||
        tryContext("webgl", baseAttrs);
      const contextMs = Math.round(performance.now() - contextStartedAt);
      if (contextMs >= 300) {
        // Creating the context waits on the GPU process and blocks the screen meanwhile
        reportDiagnostic("WARN", "PERF", `[WEBGL-INIT] Creating the video surface blocked for ${contextMs}ms`, { durationMs: contextMs });
      }

      if (!gl) {
        setWebglReady(false);
        onWebGLStatusChange?.(false);
        return false;
      }

      try {
        const glColorApi = gl as unknown as {
          drawingBufferColorSpace?: string;
          unpackColorSpace?: string;
        };
        if ("drawingBufferColorSpace" in glColorApi) {
          glColorApi.drawingBufferColorSpace = "srgb";
        }
        if ("unpackColorSpace" in glColorApi) {
          glColorApi.unpackColorSpace = "srgb";
        }
      } catch {
        // Ignore if runtime WebGL lacks colorSpace properties
      }

      const compileShader = (type: number, source: string) => {
        const shader = gl.createShader(type);
        if (!shader) return null;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
          console.warn("WebGL shader compile error:", gl.getShaderInfoLog(shader));
          gl.deleteShader(shader);
          return null;
        }
        return shader;
      };

      const vs = compileShader(gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
      const fs = compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
      if (!vs || !fs) {
        setWebglReady(false);
        onWebGLStatusChange?.(false);
        return false;
      }

      const program = gl.createProgram();
      if (!program) {
        setWebglReady(false);
        onWebGLStatusChange?.(false);
        return false;
      }
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);

      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        console.warn("WebGL program link error:", gl.getProgramInfoLog(program));
        setWebglReady(false);
        onWebGLStatusChange?.(false);
        return false;
      }

      gl.useProgram(program);

      const posBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW,
      );

      const aPos = gl.getAttribLocation(program, "a_position");
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      const configureTexture = (unit: number, texObj: WebGLTexture | null) => {
        gl.activeTexture(unit);
        gl.bindTexture(gl.TEXTURE_2D, texObj);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      };

      const tex = gl.createTexture();
      const prevTex = gl.createTexture();
      configureTexture(gl.TEXTURE1, prevTex);
      configureTexture(gl.TEXTURE0, tex);

      const uniformNames = [
        "u_texture",
        "u_prevTexture",
        "u_flowEnabled",
        "u_flowAlpha",
        "u_texSize",
        "u_time",
        "u_rotation",
        "u_bypass",
        "u_splitEnabled",
        "u_splitAxis",
        "u_splitPos",
        "u_splitCompareMode",
        "u_splitSwapped",
        "u_hasBeforeTex",
        "u_brightness",
        "u_contrast",
        "u_exposure",
        "u_highlights",
        "u_shadows",
        "u_whites",
        "u_blacks",
        "u_gamma",
        "u_peakWhiteLimit",
        "u_peakWhiteSoftKnee",
        "u_saturation",
        "u_vibrance",
        "u_hue",
        "u_temperature",
        "u_tint",
        "u_channelMode",
        "u_rgbGain",
        "u_monoTintColor",
        "u_zebraEnabled",
        "u_zebraThreshold",
        "u_zebraAnimated",
        "u_shadowCrushEnabled",
        "u_shadowCrushThreshold",
        "u_falseColorEnabled",
        "u_focusPeakingEnabled",
        "u_focusPeakingSensitivity",
        "u_focusPeakingColor",
        "u_sharpen",
        "u_blur",
        "u_vignetteAmount",
        "u_vignetteRadius",
        "u_posterizeLevels",
        "u_bwThresholdEnabled",
        "u_bwThreshold",
        "u_pixelateSize",
        "u_invert",
        "u_scanlines",
        "u_chromaticAberration",
      ];

      const locMap: Record<string, WebGLUniformLocation | null> = {};
      uniformNames.forEach((n) => {
        locMap[n] = gl.getUniformLocation(program, n);
      });

      glRef.current = gl;
      programRef.current = program;
      textureRef.current = tex;
      prevTextureRef.current = prevTex;
      hasPrevFrameRef.current = false;
      uniformsRef.current = locMap;
      maxTexSizeRef.current = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096;
      hasUploadedTextureRef.current = false;
      hasCheckedInitialUploadErrRef.current = false;
      texAllocatedSizeRef.current = { w: 0, h: 0 };
      prevTexAllocatedSizeRef.current = { w: 0, h: 0 };
      lastViewportDimsRef.current = { w: 0, h: 0 };
      if (locMap.u_texture) gl.uniform1i(locMap.u_texture, 0);
      if (locMap.u_prevTexture) gl.uniform1i(locMap.u_prevTexture, 1);
      setWebglReady(true);
      onWebGLStatusChange?.(true);
      return true;
    };

    initGL();

    const handleLost = (e: Event) => {
      e.preventDefault();
      hasUploadedTextureRef.current = false;
      setHasUploadedFrameOnce(false);
      hasCheckedInitialUploadErrRef.current = false;
      texAllocatedSizeRef.current = { w: 0, h: 0 };
      prevTexAllocatedSizeRef.current = { w: 0, h: 0 };
      presenterStatsRef.current.contextLostCount += 1;
      presenterStatsRef.current.active = false;
      emitPresenterStats(true);
    };
    const handleRestored = () => {
      presenterStatsRef.current.contextRestoredCount += 1;
      initGL();
      emitPresenterStats(true);
    };

    canvas.addEventListener("webglcontextlost", handleLost);
    canvas.addEventListener("webglcontextrestored", handleRestored);
    return () => {
      canvas.removeEventListener("webglcontextlost", handleLost);
      canvas.removeEventListener("webglcontextrestored", handleRestored);
    };
  }, [onWebGLStatusChange]);

  // Draw helper
  const drawFrame = useRef<(forceUpload?: boolean, presentedFrames?: number, drawSource?: string) => void>(() => {});
  drawFrame.current = (forceUpload: boolean = false, presentedFrames?: number, drawSource: string = "raf") => {
    const gl = glRef.current;
    const canvas = canvasRef.current;
    const program = programRef.current;
    let currTex = textureRef.current;
    let prevTex = prevTextureRef.current;
    const src = sourceRef.current;
    if (!gl || !canvas || !program || !currTex || !src) return;
    if (!hwAccelRef.current) return;
    if (forceNativeBypassRef.current) return;

    const s = settingsRef.current;
    const split = splitScreenRef.current;
    const isVideoSrc = src instanceof HTMLVideoElement;
    const flowWanted = Boolean(
      fastFlowEnabledRef.current &&
        isVideoSrc &&
        !(src as HTMLVideoElement).paused &&
        !(src as HTMLVideoElement).ended,
    );
    const isNeutral = areSettingsNeutral(s);
    const passthroughWanted = Boolean(
      passthroughGuardRef.current &&
        isVideoSrc &&
        !(src as HTMLVideoElement).paused &&
        !(src as HTMLVideoElement).ended &&
        isNeutral &&
        !split.enabled &&
        !flowWanted,
    );
    if (isNeutral && !split.enabled && !flowWanted && !passthroughWanted) {
      presenterStatsRef.current.skippedNeutralReturns += 1;
      emitPresenterStats(false);
      return;
    }

    if (surfaceBlockedRef.current) return;

    let naturalW = 0;
    let naturalH = 0;
    let isSourceReady = false;
    if (src instanceof HTMLVideoElement) {
      naturalW = src.videoWidth;
      naturalH = src.videoHeight;
      isSourceReady = src.readyState >= 2 && naturalW > 0 && naturalH > 0;
    } else if (src instanceof HTMLImageElement) {
      naturalW = src.naturalWidth;
      naturalH = src.naturalHeight;
      isSourceReady = src.complete && naturalW > 0 && naturalH > 0;
    }
    if (!isSourceReady) return;

    const maxTexSize = maxTexSizeRef.current;
    if (naturalW > maxTexSize || naturalH > maxTexSize) {
      triggerSurfaceBypass(
        `Video resolution ${naturalW}×${naturalH} exceeds WebGL max texture limit (${maxTexSize}px); using native video renderer.`,
      );
      return;
    }

    if (canvas.width !== naturalW || canvas.height !== naturalH) {
      canvas.width = naturalW;
      canvas.height = naturalH;
      hasCheckedInitialUploadErrRef.current = false;
      hasPrevFrameRef.current = false;
      texAllocatedSizeRef.current = { w: 0, h: 0 };
      prevTexAllocatedSizeRef.current = { w: 0, h: 0 };
    }
    presenterStatsRef.current.canvasW = canvas.width;
    presenterStatsRef.current.canvasH = canvas.height;

    if (gl.drawingBufferWidth === 0 || gl.drawingBufferHeight === 0) {
      triggerSurfaceBypass(
        `WebGL failed to allocate drawing buffer at ${naturalW}×${naturalH}; using native video renderer.`,
      );
      return;
    }

    const u = uniformsRef.current;
    if (
      lastViewportDimsRef.current.w !== canvas.width ||
      lastViewportDimsRef.current.h !== canvas.height
    ) {
      lastViewportDimsRef.current = { w: canvas.width, h: canvas.height };
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (u.u_texSize) gl.uniform2f(u.u_texSize, canvas.width, canvas.height);
    }

    let needsUpload = forceUpload || !hasUploadedTextureRef.current;
    if (!needsUpload && src instanceof HTMLVideoElement) {
      if (
        presentedFrames !== undefined &&
        presentedFrames !== lastPresentedFramesRef.current
      ) {
        needsUpload = true;
      } else if (!vfcActiveRef.current) {
        if (Math.abs(src.currentTime - lastVideoTimeRef.current) > 0.0001) {
          needsUpload = true;
        }
      }
    }

    const beforeSrc = beforeSourceRef.current;
    const useBeforeCompare = Boolean(
      split.enabled &&
        split.compareTarget === "liquidflow" &&
        !flowWanted &&
        beforeSrc &&
        beforeSrc.readyState >= 2 &&
        beforeSrc.videoWidth > 0 &&
        prevTex,
    );

    const nowPerf = performance.now();
    if (needsUpload) {
      const isSameMediaFrame =
        hasUploadedTextureRef.current &&
        isVideoSrc &&
        ((presentedFrames !== undefined && presentedFrames === lastPresentedFramesRef.current) ||
          (presentedFrames === undefined &&
            Math.abs((src as HTMLVideoElement).currentTime - lastVideoTimeRef.current) <= 0.0001));
      try {
        if (!hasCheckedInitialUploadErrRef.current) {
          while (gl.getError() !== gl.NO_ERROR) {
            // Drain prior GL error state once per media source / resolution
          }
        }
        if (
          hasUploadedTextureRef.current &&
          prevTex &&
          isVideoSrc &&
          !isSameMediaFrame &&
          !useBeforeCompare &&
          !passthroughWanted
        ) {
          // Zero-copy handle swap: previous currTex becomes prevTex (unit 1)
          const oldCurr = currTex;
          currTex = prevTex;
          prevTex = oldCurr;
          textureRef.current = currTex;
          prevTextureRef.current = prevTex;
          const oldSize = texAllocatedSizeRef.current;
          texAllocatedSizeRef.current = prevTexAllocatedSizeRef.current;
          prevTexAllocatedSizeRef.current = oldSize;
          hasPrevFrameRef.current = true;
        }

        if (prevTex && !passthroughWanted) {
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, prevTex);
        }
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, currTex);

        const canSubUpload =
          isVideoSrc &&
          texAllocatedSizeRef.current.w === naturalW &&
          texAllocatedSizeRef.current.h === naturalH;
        const uploadStartMs = performance.now();
        if (canSubUpload) {
          try {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
            presenterStatsRef.current.texSubImageUsed = true;
          } catch {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
            texAllocatedSizeRef.current = { w: naturalW, h: naturalH };
          }
        } else {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
          texAllocatedSizeRef.current = { w: naturalW, h: naturalH };
        }
        const uploadElapsedMs = Math.max(0, performance.now() - uploadStartMs);
        const samples = uploadDurationSamplesRef.current;
        samples.push(uploadElapsedMs);
        if (samples.length > 120) samples.shift();
        if (uploadElapsedMs > uploadMaxMsRef.current) {
          uploadMaxMsRef.current = uploadElapsedMs;
        }

        if (!hasPrevFrameRef.current && prevTex && !useBeforeCompare && !passthroughWanted) {
          // Initialize prevTex with identical dimensions/content on first upload
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, prevTex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
          prevTexAllocatedSizeRef.current = { w: naturalW, h: naturalH };
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, currTex);
        }

        if (!hasCheckedInitialUploadErrRef.current) {
          const texErr = gl.getError();
          hasCheckedInitialUploadErrRef.current = true;
          if (texErr !== gl.NO_ERROR) {
            triggerSurfaceBypass(
              `WebGL texImage2D returned error code ${texErr} on ${naturalW}×${naturalH} video surface; using native video renderer.`,
            );
            return;
          }
        }

        if (hasUploadedTextureRef.current && lastFrameUploadPerfRef.current > 0 && !isSameMediaFrame) {
          const dt = nowPerf - lastFrameUploadPerfRef.current;
          if (dt > 5 && dt < 220) {
            const prevSmooth = smoothedSourceIntervalMsRef.current;
            smoothedSourceIntervalMsRef.current =
              prevSmooth > 0 ? prevSmooth * 0.72 + dt * 0.28 : dt;
          }
        }
        if (!isSameMediaFrame || lastFrameUploadPerfRef.current === 0) {
          lastFrameUploadPerfRef.current = nowPerf;
        }
        if (!hasUploadedTextureRef.current) {
          setHasUploadedFrameOnce(true);
        }
        hasUploadedTextureRef.current = true;
        presenterStatsRef.current.texUploads += 1;
        if (drawSource === "vfc") {
          presenterStatsRef.current.vfcUploads += 1;
        } else if (drawSource === "raf-fallback") {
          presenterStatsRef.current.rafFallbackUploads += 1;
        }
        presenterStatsRef.current.lastUploadPerfMs = nowPerf;
        emitPresenterStats(false);
        if (src instanceof HTMLVideoElement) {
          lastVideoTimeRef.current = src.currentTime;
        }
        if (presentedFrames !== undefined) {
          lastPresentedFramesRef.current = presentedFrames;
        }
      } catch {
        triggerSurfaceBypass(
          `WebGL video texture upload threw an exception; using native video renderer.`,
        );
        return;
      }
    }

    if (useBeforeCompare && beforeSrc && prevTex) {
      const beforeNeedsUpload =
        forceUpload ||
        needsUpload ||
        Math.abs(beforeSrc.currentTime - lastBeforeVideoTimeRef.current) > 0.0001;
      if (beforeNeedsUpload) {
        try {
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, prevTex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, beforeSrc);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, currTex);
          lastBeforeVideoTimeRef.current = beforeSrc.currentTime;
        } catch {
          // ignore transient before-source upload errors
        }
      }
    } else {
      lastBeforeVideoTimeRef.current = -1;
    }

    const set1f = (name: string, val: number) => {
      if (u[name] !== null && u[name] !== undefined) gl.uniform1f(u[name], val);
    };

    const flowActiveDraw = Boolean(flowWanted && hasPrevFrameRef.current && prevTex && !useBeforeCompare);
    const intervalMs = Math.max(8, smoothedSourceIntervalMsRef.current || 33.33);
    const flowAlpha = flowActiveDraw && lastFrameUploadPerfRef.current > 0
      ? Math.max(0, Math.min(1, (nowPerf - lastFrameUploadPerfRef.current) / intervalMs))
      : 1.0;

    set1f("u_flowEnabled", flowActiveDraw ? 1.0 : 0.0);
    set1f("u_flowAlpha", flowAlpha);

    if (s.zebraEnabled && s.zebraAnimated) {
      set1f("u_time", nowPerf * 0.001);
    }
    set1f("u_rotation", ((rotationRef.current % 360) + 360) % 360);
    const isPurePassthrough =
      bypassRef.current || (isNeutral && !split.enabled && !flowWanted);
    set1f("u_bypass", isPurePassthrough ? 1.0 : 0.0);
    set1f("u_splitEnabled", split.enabled ? 1.0 : 0.0);
    set1f("u_splitAxis", split.orientation === "horizontal" ? 1.0 : 0.0);
    set1f("u_splitPos", split.pos);
    set1f("u_splitCompareMode", split.compareTarget === "liquidflow" ? 1.0 : 0.0);
    set1f("u_splitSwapped", split.splitSwapped ? 1.0 : 0.0);
    set1f("u_hasBeforeTex", useBeforeCompare ? 1.0 : 0.0);

    set1f("u_brightness", s.brightness / 100);
    set1f("u_contrast", s.contrast / 100);
    set1f("u_exposure", s.exposure);
    set1f("u_highlights", s.highlights / 100);
    set1f("u_shadows", s.shadows / 100);
    set1f("u_whites", s.whites / 100);
    set1f("u_blacks", s.blacks / 100);
    set1f("u_gamma", s.gamma);
    set1f("u_peakWhiteLimit", s.peakWhiteLimit);
    set1f("u_peakWhiteSoftKnee", s.peakWhiteSoftKnee ? 1.0 : 0.0);

    set1f("u_saturation", s.saturation / 100);
    set1f("u_vibrance", s.vibrance / 100);
    set1f("u_hue", s.hue);
    set1f("u_temperature", s.temperature / 100);
    set1f("u_tint", s.tint / 100);

    set1f("u_channelMode", mapChannelModeToFloat(s.channelMode));
    if (u.u_rgbGain) gl.uniform3f(u.u_rgbGain, s.redGain, s.greenGain, s.blueGain);
    const [mr, mg, mb] = hexToRgb01(s.monoTintColor);
    if (u.u_monoTintColor) gl.uniform3f(u.u_monoTintColor, mr, mg, mb);

    set1f("u_zebraEnabled", s.zebraEnabled ? 1.0 : 0.0);
    set1f("u_zebraThreshold", s.zebraThreshold);
    set1f("u_zebraAnimated", s.zebraAnimated ? 1.0 : 0.0);
    set1f("u_shadowCrushEnabled", s.shadowCrushEnabled ? 1.0 : 0.0);
    set1f("u_shadowCrushThreshold", s.shadowCrushThreshold);
    set1f("u_falseColorEnabled", s.falseColorEnabled ? 1.0 : 0.0);
    set1f("u_focusPeakingEnabled", s.focusPeakingEnabled ? 1.0 : 0.0);
    set1f("u_focusPeakingSensitivity", s.focusPeakingSensitivity);
    const [pr, pg, pb] = hexToRgb01(s.focusPeakingColor);
    if (u.u_focusPeakingColor) gl.uniform3f(u.u_focusPeakingColor, pr, pg, pb);

    set1f("u_sharpen", s.sharpen);
    set1f("u_blur", s.blur);
    set1f("u_vignetteAmount", s.vignetteAmount);
    set1f("u_vignetteRadius", s.vignetteRadius);
    set1f("u_posterizeLevels", s.posterizeLevels);
    set1f("u_bwThresholdEnabled", s.bwThresholdEnabled ? 1.0 : 0.0);
    set1f("u_bwThreshold", s.bwThreshold);
    set1f("u_pixelateSize", s.pixelateSize);
    set1f("u_invert", s.invert ? 1.0 : 0.0);
    set1f("u_scanlines", s.scanlines);
    set1f("u_chromaticAberration", s.chromaticAberration);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    presenterStatsRef.current.lastDrawPerfMs = nowPerf;
    presenterStatsRef.current.lastDrawSource = drawSource;
    if (passthroughWanted) {
      presenterStatsRef.current.passthroughDraws += 1;
    }
    if (drawSource === "heartbeat") {
      presenterStatsRef.current.heartbeatDraws += 1;
    }
    emitPresenterStats(false);

    // Lightweight surface readback verification during initial active video playback:
    // detects Windows D3D11 / Dolby Vision / 10-bit HDR hardware overlays where WebGL texImage2D
    // uploads pure black (0,0,0) while the native <video> renders visibly underneath.
    if (
      !isPhoto &&
      src instanceof HTMLVideoElement &&
      !hasVerifiedNonBlackRef.current &&
      !src.paused &&
      src.readyState >= 2
    ) {
      const now = performance.now();
      if (now - lastBlackProbeAtRef.current >= 280) {
        lastBlackProbeAtRef.current = now;
        let glMax = 0;
        try {
          const px = new Uint8Array(4);
          const pts = [
            [0.25, 0.25],
            [0.75, 0.25],
            [0.5, 0.5],
            [0.25, 0.75],
            [0.75, 0.75],
          ];
          const dw = gl.drawingBufferWidth;
          const dh = gl.drawingBufferHeight;
          for (const [rx, ry] of pts) {
            const x = Math.max(0, Math.min(dw - 1, Math.floor(dw * rx)));
            const y = Math.max(0, Math.min(dh - 1, Math.floor(dh * ry)));
            gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
            const m = Math.max(px[0], px[1], px[2]);
            if (m > glMax) glMax = m;
            if (glMax > 6) break;
          }
        } catch {
          glMax = 10; // Cannot probe safely; assume non-black
        }

        if (glMax > 6) {
          hasVerifiedNonBlackRef.current = true;
        } else {
          const p2d = probeSource2D(src);
          if (p2d.ok && p2d.maxRgb > 12 && !s.bwThresholdEnabled && !s.falseColorEnabled && s.peakWhiteLimit > 0.15) {
            blackCheckCountRef.current += 2;
            if (blackCheckCountRef.current >= 3) {
              triggerSurfaceBypass(
                "WebGL texture readback produced blank output while video surface is active; using native video renderer.",
              );
            }
          } else {
            if (blackCheckStartMediaTimeRef.current < 0) {
              blackCheckStartMediaTimeRef.current = src.currentTime;
            }
            blackCheckCountRef.current += 1;
            const advancedSec = Math.abs(src.currentTime - blackCheckStartMediaTimeRef.current);
            if (blackCheckCountRef.current >= 4 && advancedSec >= 0.9) {
              triggerSurfaceBypass(
                "Video texture readback returned all-black frames during active playback (likely HDR / Dolby Vision hardware overlay); using native video renderer.",
              );
            }
          }
        }
      }
    }
  };

  // Track source media dimensions and upload on source/mediaKey change
  useEffect(() => {
    if (lastMediaKeyRef.current !== mediaKey) {
      lastMediaKeyRef.current = mediaKey;
      hasUploadedTextureRef.current = false;
      setHasUploadedFrameOnce(false);
      hasPrevFrameRef.current = false;
      lastFrameUploadPerfRef.current = 0;
      flowSampleTimesRef.current = [];
      hasCheckedInitialUploadErrRef.current = false;
      lastVideoTimeRef.current = -1;
      lastPresentedFramesRef.current = -1;
      vfcActiveRef.current = false;
      lastVfcPerfMsRef.current = 0;
      hasVerifiedNonBlackRef.current = false;
      blackCheckCountRef.current = 0;
      blackCheckStartMediaTimeRef.current = -1;
      lastBlackProbeAtRef.current = 0;
      uploadDurationSamplesRef.current = [];
      uploadMaxMsRef.current = 0;
      presenterStatsRef.current.uploadP50Ms = null;
      presenterStatsRef.current.uploadP95Ms = null;
      presenterStatsRef.current.uploadMaxMs = null;
      presenterStatsRef.current.uploadSampleCount = 0;
      if (surfaceBlockedRef.current) {
        surfaceBlockedRef.current = false;
        setSurfaceBlocked(false);
        presenterStatsRef.current.surfaceBypassed = false;
        presenterStatsRef.current.bypassReason = null;
        emitPresenterStats(true);
        onSurfaceBypassRef.current?.(false);
      }
    }

    if (!sourceElement) {
      setSourceDims({ w: 0, h: 0 });
      return;
    }

    const syncDimsAndDraw = (forceUpload: boolean) => {
      if (sourceElement instanceof HTMLVideoElement) {
        if (sourceElement.videoWidth > 0 && sourceElement.videoHeight > 0) {
          setSourceDims((prev) =>
            prev.w === sourceElement.videoWidth && prev.h === sourceElement.videoHeight
              ? prev
              : { w: sourceElement.videoWidth, h: sourceElement.videoHeight },
          );
          drawFrame.current(forceUpload);
        }
      } else if (sourceElement instanceof HTMLImageElement) {
        if (sourceElement.naturalWidth > 0 && sourceElement.naturalHeight > 0) {
          setSourceDims((prev) =>
            prev.w === sourceElement.naturalWidth && prev.h === sourceElement.naturalHeight
              ? prev
              : { w: sourceElement.naturalWidth, h: sourceElement.naturalHeight },
          );
          drawFrame.current(forceUpload);
        }
      }
    };

    syncDimsAndDraw(true);

    if (sourceElement instanceof HTMLVideoElement) {
      const onFrameUpdate = () => syncDimsAndDraw(true);
      // Avoid redundant timeupdate uploads during playback if rVFC is driving frame uploads
      const onTimeUpdate = () => {
        if (vfcActiveRef.current && !sourceElement.paused) return;
        syncDimsAndDraw(false);
      };
      sourceElement.addEventListener("loadedmetadata", onFrameUpdate);
      sourceElement.addEventListener("loadeddata", onFrameUpdate);
      sourceElement.addEventListener("seeked", onFrameUpdate);
      sourceElement.addEventListener("canplay", onFrameUpdate);
      sourceElement.addEventListener("resize", onFrameUpdate);
      sourceElement.addEventListener("playing", onFrameUpdate);
      sourceElement.addEventListener("timeupdate", onTimeUpdate);
      return () => {
        sourceElement.removeEventListener("loadedmetadata", onFrameUpdate);
        sourceElement.removeEventListener("loadeddata", onFrameUpdate);
        sourceElement.removeEventListener("seeked", onFrameUpdate);
        sourceElement.removeEventListener("canplay", onFrameUpdate);
        sourceElement.removeEventListener("resize", onFrameUpdate);
        sourceElement.removeEventListener("playing", onFrameUpdate);
        sourceElement.removeEventListener("timeupdate", onTimeUpdate);
      };
    } else if (sourceElement instanceof HTMLImageElement) {
      const onLoad = () => syncDimsAndDraw(true);
      sourceElement.addEventListener("load", onLoad);
      return () => {
        sourceElement.removeEventListener("load", onLoad);
      };
    }
  }, [sourceElement, mediaKey, isPhoto]);

  // Also redraw when LiquidFlow comparison beforeSourceElement seeks/updates
  useEffect(() => {
    if (!beforeSourceElement || !shouldRenderCanvas) return;
    const onBeforeUpdate = () => drawFrame.current(false);
    beforeSourceElement.addEventListener("loadeddata", onBeforeUpdate);
    beforeSourceElement.addEventListener("seeked", onBeforeUpdate);
    beforeSourceElement.addEventListener("timeupdate", onBeforeUpdate);
    return () => {
      beforeSourceElement.removeEventListener("loadeddata", onBeforeUpdate);
      beforeSourceElement.removeEventListener("seeked", onBeforeUpdate);
      beforeSourceElement.removeEventListener("timeupdate", onBeforeUpdate);
    };
  }, [beforeSourceElement, shouldRenderCanvas]);

  // If bypassed due to black intro frames, periodically probe 2D surface in background to auto-resume WebGL once visible frames appear
  useEffect(() => {
    if (!surfaceBlocked || isPhoto || !isPlaying || !hwAcceleration) return;
    const videoEl = sourceElement instanceof HTMLVideoElement ? sourceElement : null;
    if (!videoEl) return;

    const timer = window.setInterval(() => {
      if (videoEl.paused || videoEl.readyState < 2 || videoEl.videoWidth <= 0) return;
      const p2d = probeSource2D(videoEl);
      if (p2d.ok && p2d.maxRgb > 12) {
        hasVerifiedNonBlackRef.current = true;
        surfaceBlockedRef.current = false;
        setSurfaceBlocked(false);
        onSurfaceBypassRef.current?.(false);
        drawFrame.current(true);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [surfaceBlocked, isPhoto, isPlaying, sourceElement, hwAcceleration]);

  // Immediate uniform redraw whenever sliders, split view, bypass, or rotation change (zero texture re-upload!)
  useEffect(() => {
    if (!shouldRenderCanvas) return;
    drawFrame.current(false);
  }, [settings, splitScreen, isOriginalBypass, rotation, shouldRenderCanvas, beforeSourceElement]);

  // Reset FastFlow telemetry whenever Fast Optical Flow is inactive
  useEffect(() => {
    const active = Boolean(
      shouldRenderCanvas && fastFlowEnabled && !isPhoto && isPlaying,
    );
    if (!active) {
      flowSampleTimesRef.current = [];
      onFastFlowStatsRef.current?.({
        active: false,
        outputFps: null,
        sourceFps: null,
        error: surfaceBlocked ? "WebGL surface bypassed" : null,
      });
    }
  }, [shouldRenderCanvas, fastFlowEnabled, isPhoto, isPlaying, surfaceBlocked]);

  // Frame upload via requestVideoFrameCallback + high-refresh optical-flow / fullscreen keepalive rAF loop
  useEffect(() => {
    if (!shouldRenderCanvas) return;
    const animatedZebra = Boolean(settings.zebraEnabled && settings.zebraAnimated);
    const fastFlowActive = Boolean(fastFlowEnabled && !isPhoto && isPlaying);
    const keepalivePresent = Boolean(fullscreenKeepalivePresent && !isPhoto && isPlaying);
    const needsAnimationLoop = isPlaying || animatedZebra;
    if (!needsAnimationLoop) return;

    let rafId = 0;
    let vfcId: number | null = null;
    let cancelled = false;
    let nextDrawDueTs = 0;
    let lastFallbackUploadTs = 0;
    const videoEl = sourceElement instanceof HTMLVideoElement ? sourceElement : null;
    const supportsVfc = Boolean(videoEl && "requestVideoFrameCallback" in videoEl);
    vfcActiveRef.current = false;
    lastVfcPerfMsRef.current = 0;

    const recordFlowFrameAndEmit = (now: number) => {
      if (!fastFlowActive) return;
      const samples = flowSampleTimesRef.current;
      samples.push(now);
      const cutoff = now - 750;
      while (samples.length > 0 && samples[0] < cutoff) {
        samples.shift();
      }
      if (now - lastFlowStatsEmitRef.current >= 260) {
        lastFlowStatsEmitRef.current = now;
        let outFps: number | null = null;
        if (samples.length >= 2) {
          const span = samples[samples.length - 1] - samples[0];
          if (span > 40) {
            outFps = Math.max(1, Math.round(((samples.length - 1) * 1000) / span));
          }
        }
        const srcMs = smoothedSourceIntervalMsRef.current;
        const srcFps = srcMs > 2 ? Math.max(1, Math.round(1000 / srcMs)) : null;
        onFastFlowStatsRef.current?.({
          active: true,
          outputFps: outFps,
          sourceFps: srcFps,
          error: null,
        });
      }
    };

    const startRaf = () => {
      if (rafId !== 0 || cancelled) return;
      const tick = (now: number) => {
        if (cancelled) return;
        // Stop rAF only when rVFC handles decoded frames and neither animated zebra, Fast Optical Flow, nor fullscreen keepalive needs vsync draws
        if (!animatedZebra && !fastFlowActive && !keepalivePresent && vfcActiveRef.current) {
          rafId = 0;
          return;
        }
        if (keepalivePresent && !fastFlowActive && !animatedZebra) {
          // NEVER upload textures on audio-clock currentTime ticks while rVFC is active (prevents 144Hz D3D11/ANGLE copy flood!).
          // Only fall back to a rate-limited texture upload if rVFC genuinely starves (>250ms), otherwise emit a lightweight
          // quad-only heartbeat redraw (forceUpload=false, zero texture copy) if no frame was drawn in the last >=160ms.
          const vfcStalled =
            !vfcActiveRef.current ||
            lastVfcPerfMsRef.current === 0 ||
            now - lastVfcPerfMsRef.current >= 250;
          const timeMoved =
            videoEl !== null &&
            Math.abs(videoEl.currentTime - lastVideoTimeRef.current) > 0.0005;
          const fallbackIntervalMs = videoEl !== null && videoEl.readyState <= 2 ? 400 : 100;
          if (vfcStalled && timeMoved && now - lastFallbackUploadTs >= fallbackIntervalMs) {
            lastFallbackUploadTs = now;
            drawFrame.current(true, undefined, "raf-fallback");
            presenterStatsRef.current.rafDraws += 1;
            emitPresenterStats(false);
          } else if (now - presenterStatsRef.current.lastDrawPerfMs >= 160) {
            drawFrame.current(false, undefined, "heartbeat");
            presenterStatsRef.current.rafDraws += 1;
            emitPresenterStats(false);
          }
          rafId = requestAnimationFrame(tick);
          return;
        }
        const targetHz = fastFlowTargetFpsRef.current;
        if (fastFlowActive && targetHz && targetHz > 0 && targetHz < 240) {
          const stepMs = 1000 / targetHz;
          if (nextDrawDueTs > 0 && now + 1.5 < nextDrawDueTs) {
            rafId = requestAnimationFrame(tick);
            return;
          }
          nextDrawDueTs =
            nextDrawDueTs > 0
              ? Math.max(now - stepMs, nextDrawDueTs + stepMs)
              : now + stepMs;
        }
        drawFrame.current(false, undefined, "raf");
        presenterStatsRef.current.rafDraws += 1;
        recordFlowFrameAndEmit(now);
        emitPresenterStats(false);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    };

    if (!supportsVfc || animatedZebra || fastFlowActive || keepalivePresent || !vfcActiveRef.current) {
      startRaf();
    }

    if (videoEl && supportsVfc && isPlaying) {
      const onVfc = (now: number, metadata?: { presentedFrames?: number }) => {
        if (cancelled) return;
        vfcActiveRef.current = true;
        lastVfcPerfMsRef.current = now || performance.now();
        presenterStatsRef.current.vfcCallbacks += 1;
        const pf = metadata?.presentedFrames;
        // Pass forceUpload=false so presentedFrames deduplication guarantees at most 1 GPU upload per unique decoded video frame
        drawFrame.current(false, pf, "vfc");
        emitPresenterStats(false);
        if ("requestVideoFrameCallback" in videoEl) {
          vfcId = (videoEl as any).requestVideoFrameCallback(onVfc);
        }
      };
      vfcId = (videoEl as any).requestVideoFrameCallback(onVfc);
    }

    return () => {
      cancelled = true;
      if (rafId !== 0) cancelAnimationFrame(rafId);
      if (vfcId !== null && videoEl && "cancelVideoFrameCallback" in videoEl) {
        (videoEl as any).cancelVideoFrameCallback(vfcId);
      }
    };
  }, [
    shouldRenderCanvas,
    isPlaying,
    isPhoto,
    fastFlowEnabled,
    fastFlowTargetFps,
    fullscreenKeepalivePresent,
    settings.zebraEnabled,
    settings.zebraAnimated,
    sourceElement,
  ]);

  const splitBoxRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    const el = splitContainerRef.current;
    if (!el) return;
    const updateSize = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setStageSize((prev) =>
          Math.abs(prev.w - r.width) < 1 && Math.abs(prev.h - r.height) < 1
            ? prev
            : { w: r.width, h: r.height },
        );
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [shouldRenderCanvas, splitScreen.enabled]);

  const isHorizontalSplit = splitScreen.orientation === "horizontal";

  // Drag handler for Split-Screen Before/After divider (Vertical L|R or Horizontal T/B)
  useEffect(() => {
    if (!isDraggingSplit) return;
    const handleMove = (e: PointerEvent) => {
      const box = splitBoxRef.current || splitContainerRef.current;
      if (!box || !onChangeSplitPos) return;
      const rect = box.getBoundingClientRect();
      if (isHorizontalSplit) {
        if (rect.height <= 0) return;
        const pct = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height));
        onChangeSplitPos(pct);
      } else {
        if (rect.width <= 0) return;
        const pct = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
        onChangeSplitPos(pct);
      }
    };
    const handleUp = () => {
      setIsDraggingSplit(false);
      document.body.style.cursor = "";
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
  }, [isDraggingSplit, isHorizontalSplit, onChangeSplitPos]);

  if (!webglReady || !hwAcceleration) return null;

  const effZoomX = zoomX !== undefined ? zoomX : zoom;
  const effZoomY = zoomY !== undefined ? zoomY : zoom;

  // Compute exact fitted media box matching CSS object-contain + transform
  const normRot = ((rotation % 360) + 360) % 360;
  const baseScale =
    stageSize.w > 0 && stageSize.h > 0 && sourceDims.w > 0 && sourceDims.h > 0
      ? Math.min(stageSize.w / sourceDims.w, stageSize.h / sourceDims.h)
      : 0;
  const unrotatedW = baseScale > 0 ? sourceDims.w * baseScale : stageSize.w;
  const unrotatedH = baseScale > 0 ? sourceDims.h * baseScale : stageSize.h;
  const isQuarterTurn = normRot === 90 || normRot === 270;
  const renderedW = (isQuarterTurn ? unrotatedH : unrotatedW) * effZoomX;
  const renderedH = (isQuarterTurn ? unrotatedW : unrotatedH) * effZoomY;

  return (
    <>
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${effZoomX}, ${effZoomY}) rotate(${rotation}deg)`,
          clipPath: clipPath || undefined,
          backfaceVisibility: "hidden",
          transition: "none",
          zIndex: 15,
          opacity: shouldRenderCanvas && hasUploadedFrameOnce ? 1 : 0,
        }}
      />

      {/* Interactive Split-Screen Before/After Divider */}
      {shouldRenderCanvas && splitScreen.enabled && (
        <div
          ref={splitContainerRef}
          className="absolute inset-0 pointer-events-none z-[25] overflow-hidden"
        >
          <div
            ref={splitBoxRef}
            className="absolute pointer-events-none"
            style={
              renderedW > 0 && renderedH > 0 && stageSize.w > 0 && stageSize.h > 0
                ? {
                    width: `${renderedW}px`,
                    height: `${renderedH}px`,
                    left: `${(stageSize.w - renderedW) / 2 + pan.x}px`,
                    top: `${(stageSize.h - renderedH) / 2 + pan.y}px`,
                  }
                : { inset: 0 }
            }
          >
            {isHorizontalSplit ? (
              <div
                className="split-divider-handle absolute left-0 right-0 h-0.5 bg-white/90 shadow-[0_0_10px_rgba(0,0,0,0.9)] pointer-events-auto cursor-ns-resize"
                style={{ top: `${splitScreen.pos * 100}%` }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingSplit(true);
                  document.body.style.cursor = "ns-resize";
                }}
              >
                <div className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-6 rounded-full bg-zinc-900/90 border border-white/80 shadow-xl flex flex-col items-center justify-center gap-0.5 cursor-ns-resize">
                  <div className="h-0.5 w-4 bg-white/80 rounded-full" />
                  <div className="h-0.5 w-4 bg-white/80 rounded-full" />
                </div>
                {(() => {
                  const beforeLabel = splitScreen.compareTarget === "liquidflow" ? "Before (Native)" : "Original";
                  const afterLabel =
                    splitScreen.compareTarget === "liquidflow"
                      ? afterSplitLabel || "After (LiquidFlow)"
                      : "Adjusted";
                  const topIsBefore = !splitScreen.splitSwapped;
                  return (
                    <>
                      <span
                        className={`absolute left-3 bottom-2 px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold uppercase pointer-events-none ${
                          topIsBefore
                            ? "bg-black/75 border-zinc-700 text-zinc-200"
                            : "bg-blue-600/85 border-blue-400 text-white"
                        }`}
                      >
                        {topIsBefore ? beforeLabel : afterLabel}
                      </span>
                      <span
                        className={`absolute left-3 top-2 px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold uppercase pointer-events-none ${
                          !topIsBefore
                            ? "bg-black/75 border-zinc-700 text-zinc-200"
                            : "bg-blue-600/85 border-blue-400 text-white"
                        }`}
                      >
                        {topIsBefore ? afterLabel : beforeLabel}
                      </span>
                    </>
                  );
                })()}
              </div>
            ) : (
              <div
                className="split-divider-handle absolute top-0 bottom-0 w-0.5 bg-white/90 shadow-[0_0_10px_rgba(0,0,0,0.9)] pointer-events-auto cursor-ew-resize"
                style={{ left: `${splitScreen.pos * 100}%` }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsDraggingSplit(true);
                  document.body.style.cursor = "ew-resize";
                }}
              >
                <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-6 h-10 rounded-full bg-zinc-900/90 border border-white/80 shadow-xl flex items-center justify-center gap-0.5 cursor-ew-resize">
                  <div className="w-0.5 h-4 bg-white/80 rounded-full" />
                  <div className="w-0.5 h-4 bg-white/80 rounded-full" />
                </div>
                {(() => {
                  const beforeLabel = splitScreen.compareTarget === "liquidflow" ? "Before (Native)" : "Original";
                  const afterLabel =
                    splitScreen.compareTarget === "liquidflow"
                      ? afterSplitLabel || "After (LiquidFlow)"
                      : "Adjusted";
                  const leftIsBefore = !splitScreen.splitSwapped;
                  return (
                    <>
                      <span
                        className={`absolute top-3 right-2 px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold uppercase pointer-events-none whitespace-nowrap ${
                          leftIsBefore
                            ? "bg-black/75 border-zinc-700 text-zinc-200"
                            : "bg-blue-600/85 border-blue-400 text-white"
                        }`}
                      >
                        {leftIsBefore ? beforeLabel : afterLabel}
                      </span>
                      <span
                        className={`absolute top-3 left-2 px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold uppercase pointer-events-none whitespace-nowrap ${
                          !leftIsBefore
                            ? "bg-black/75 border-zinc-700 text-zinc-200"
                            : "bg-blue-600/85 border-blue-400 text-white"
                        }`}
                      >
                        {leftIsBefore ? afterLabel : beforeLabel}
                      </span>
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
