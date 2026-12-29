/** Keeps two views of the same map (the undocked map and its remote) on the same place. */
export interface LinkedMapCamera {
  mx: number;
  my: number;
  zoom: number;
  /** Width of the view that moved, so that the other one can show the same area. */
  width: number;
}

export interface MapCameraLink {
  publish: (from: string, cam: LinkedMapCamera) => void;
  join: (id: string, onMove: (cam: LinkedMapCamera) => void) => () => void;
}

export function createMapCameraLink(): MapCameraLink {
  const members = new Map<string, (cam: LinkedMapCamera) => void>();
  let last: LinkedMapCamera | null = null;
  return {
    publish(from, cam) {
      last = cam;
      members.forEach((onMove, id) => {
        if (id !== from) onMove(cam);
      });
    },
    join(id, onMove) {
      members.set(id, onMove);
      if (last) onMove(last);
      return () => {
        members.delete(id);
      };
    },
  };
}
