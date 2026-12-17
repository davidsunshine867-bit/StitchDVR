import React, { createContext, useCallback, useContext, useState } from "react";
import { Album } from "../types";
import { ContextMenuHandlers, ContextMenuTarget } from "../contextMenuTypes";
import { ContextMenu } from "../components/ContextMenu";
import { ActiveContextModal, ContextActionModals } from "../components/ContextActionModals";

interface ContextMenuState {
  x: number;
  y: number;
  target: ContextMenuTarget;
}

interface ContextMenuContextValue {
  openContextMenu: (e: React.MouseEvent, target: ContextMenuTarget) => void;
  closeContextMenu: () => void;
  openModalForTarget: (modal: ActiveContextModal) => void;
}

const ContextMenuContext = createContext<ContextMenuContextValue | null>(null);

export const useContextMenu = (): ContextMenuContextValue => {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) {
    return {
      openContextMenu: () => {},
      closeContextMenu: () => {},
      openModalForTarget: () => {},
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

  const openContextMenu = useCallback(
    (e: React.MouseEvent, target: ContextMenuTarget) => {
      e.preventDefault();
      e.stopPropagation();
      setMenuState({
        x: e.clientX,
        y: e.clientY,
        target,
      });
    },
    [],
  );

  const closeContextMenu = useCallback(() => {
    setMenuState(null);
  }, []);

  const openModalForTarget = useCallback((modal: ActiveContextModal) => {
    setMenuState(null);
    setActiveModal(modal);
  }, []);

  return (
    <ContextMenuContext.Provider
      value={{ openContextMenu, closeContextMenu, openModalForTarget }}
    >
      {children}
      {menuState && (
        <ContextMenu
          x={menuState.x}
          y={menuState.y}
          target={menuState.target}
          onClose={closeContextMenu}
          onOpenModal={setActiveModal}
          handlers={handlers}
        />
      )}
      <ContextActionModals
        modal={activeModal}
        onClose={() => setActiveModal(null)}
        albums={albums}
        handlers={handlers}
      />
    </ContextMenuContext.Provider>
  );
};
