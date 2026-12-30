import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { keepPicked, pickedOn } from "./picked";

// Period picked on a CPF page ("" for none), which survives a visit to Config.
export function usePicked() {
  const { pathname } = useLocation();
  const [picked, setPicked] = useState(() => pickedOn(pathname));
  useEffect(() => keepPicked(pathname, picked), [pathname, picked]);
  return [picked, setPicked] as const;
}
