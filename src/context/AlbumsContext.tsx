import { createContext, useContext } from "react";
import type { Album } from "../types";

/** All albums, for windows that offer a choice of album anywhere in the app. */
export const AlbumsContext = createContext<Album[]>([]);

export const useAllAlbums = (): Album[] => useContext(AlbumsContext);
