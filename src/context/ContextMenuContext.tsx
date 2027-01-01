import React, { createContext, useCallback, useContext, useState } from "react";
import { createPortal } from "react-dom";
import { Album } from "../types";
import {
  eventWindow,
  lastInputWindow,
  topLayerPortalTarget,
  SurfaceWindowContext,
} from "../multiscreen/surfaceContext";
import { ContextMenuHandlers, ContextMenuTarget } from "../contextMenuTypes";
import { AlbumsContext } from "./AlbumsContext";
import { ContextMenu } from "../components/ContextMenu";
import { refuseWhileLocked } from "../playerLock";
import { ActiveContextModal, ContextActionModals } from "../components/ContextActionModals";

interface ContextMenuState {
  x: number;
  y: number;
  target: ContextMenuTarget;
  /** The window that was right-clicked in. */
  win: Window;
}

interface ContextMenuContextValue {
  openContextMenu: (e: React.MouseEvent, target: ContextMenuTarget) => void;
  closeContextMenu: () => void;
  openModalForTarget: (modal: ActiveContextModal) => void;
  openInAlbum: ContextMenuHandlers["onOpenInAlbum"];
  /** A right-click menu, or a window opened from one, is on screen. */
  isContextMenuBusy: boolean;
}

const ContextMenuContext = createContext<ContextMenuContextValue | null>(null);

export const useContextMenu = (): ContextMenuContextValue => {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) {
    return {
      openContextMenu: () => {},
      closeContextMenu: () => {},
      openModalForTarget: () => {},
      openInAlbum: () => {},
      isContextMenuBusy: false,
    };
  }
  return ctx;
};

interface ContextMenuProviderProps {
  albums: Album[];
  handlers: ContextMenuHandlers;
  children: React.ReactNode;
}

export const ContextMenuProvider: React.FC<ContextMenuProviderProps> = ({
  albums,
  handlers,
  children,
}) => {
  const [menuState, setMenuState] = useState<ContextMenuState | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveContextModal | null>(null);
  const [modalWin, setModalWin] = useState<Window>(window);

  const openContextMenu = useCallback(
    (e: React.MouseEvent, target: ContextMenuTarget) => {
      e.preventDefault();
      e.stopPropagation();
      setMenuState({
        x: e.clientX,
        y: e.clientY,
        target,
        win: eventWindow(e),
      });
    },
    [],
  );

  const closeContextMenu = useCallback(() => {
    setMenuState(null);
  }, []);

  const openModalForTarget = useCallback((modal: ActiveContextModal) => {
    setMenuState(null);
    // The locked player may be playing this file, or one in this folder.
    if ((modal.kind === "rename" || modal.kind === "delete") && refuseWhileLocked("any")) return;
    setModalWin(lastInputWindow());
    setActiveModal(modal);
  }, []);

  return (
    <ContextMenuContext.Provider
      value={{
        openContextMenu,
        closeContextMenu,
        openModalForTarget,
        openInAlbum: handlers.onOpenInAlbum,
        isContextMenuBusy: menuState !== null || activeModal !== null,
      }}
    >
      <AlbumsContext.Provider value={albums}>
      {children}
      {menuState && (
        <SurfaceWindowContext.Provider value={menuState.win}>
        <ContextMenu
          x={menuState.x}
          y={menuState.y}
          target={menuState.target}
          onClose={closeContextMenu}
          onOpenModal={openModalForTarget}
          handlers={handlers}
        />
        </SurfaceWindowContext.Provider>
      )}
      <SurfaceWindowContext.Provider value={modalWin}>
        {createPortal(
          <ContextActionModals
            modal={activeModal}
            onClose={() => setActiveModal(null)}
            albums={albums}
            handlers={handlers}
          />,
          topLayerPortalTarget(modalWin),
        )}
      </SurfaceWindowContext.Provider>
      </AlbumsContext.Provider>
    </ContextMenuContext.Provider>
  );
};
