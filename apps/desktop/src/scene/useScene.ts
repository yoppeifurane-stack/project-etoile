/**
 * `useScene(key, context, priority)` (docs/12 §7): a screen shows a scene while it is mounted.
 * `useSceneSnapshot()` reads what is shown (the background picture, the music).
 * @see docs/12_assets.md §7
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { SceneContext } from '@etoile/assets';
import { director, type SceneSnapshot } from './director.ts';

/** Shows a scene on a layer while the component is mounted; follows changes of key or context. */
export function useScene(key: string | null, ctx: SceneContext, priority: number): void {
  const id = useRef<number | null>(null);
  const ctxKey = JSON.stringify(ctx);
  useEffect(() => {
    if (key === null) return;
    if (id.current === null) id.current = director.push(key, ctx, priority);
    else director.update(id.current, key, ctx);
    // the context is compared by its JSON (a new object each render)
  }, [key, ctxKey, priority]);
  useEffect(
    () => () => {
      if (id.current !== null) director.pop(id.current);
      id.current = null;
    },
    [],
  );
  useEffect(() => {
    if (key === null && id.current !== null) {
      director.pop(id.current);
      id.current = null;
    }
  }, [key]);
}

/** What the director shows now. */
export function useSceneSnapshot(): SceneSnapshot {
  return useSyncExternalStore(director.subscribe, director.getSnapshot, director.getSnapshot);
}
