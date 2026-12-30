import React, { useEffect, useState } from "react";
import { getFilmstripStatus } from "../utils";

/** "Loading filmstrip... (34%)", plus the reason while it is held back. */
export const FilmstripLoadingText: React.FC<{ file?: File | null }> = ({ file }) => {
  const [status, setStatus] = useState(() => getFilmstripStatus(file));

  useEffect(() => {
    const update = () =>
      setStatus((prev) => {
        const next = getFilmstripStatus(file);
        return next.percent === prev.percent && next.waiting === prev.waiting ? prev : next;
      });
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [file]);

  return (
    <span>
      Loading filmstrip... ({status.percent}%){status.waiting ? `, ${status.waiting}` : ""}
    </span>
  );
};
