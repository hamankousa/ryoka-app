import { useRef } from "react";
import { GestureResponderEvent, PanResponder, PanResponderCallbacks, PanResponderGestureState } from "react-native";

type Handlers = Pick<
  PanResponderCallbacks,
  | "onStartShouldSetPanResponder"
  | "onMoveShouldSetPanResponder"
  | "onMoveShouldSetPanResponderCapture"
  | "onPanResponderGrant"
  | "onPanResponderMove"
  | "onPanResponderRelease"
  | "onPanResponderTerminate"
  | "onPanResponderTerminationRequest"
>;

type Event = GestureResponderEvent;
type State = PanResponderGestureState;

/**
 * A PanResponder made once for the life of the component, whose handlers always see the
 * latest props and state.
 *
 * Making a new PanResponder on every render (useMemo with changing inputs) breaks a drag that
 * is in progress: the new one starts counting the finger's movement from zero. While a song
 * plays, the player renders several times a second, so a drag on the position bar, the tempo
 * slider or the sheet only followed part of the finger.
 */
export function useStablePanResponder(handlers: Handlers) {
  const latest = useRef(handlers);
  latest.current = handlers;
  const responder = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  if (responder.current === null) {
    responder.current = PanResponder.create({
      onStartShouldSetPanResponder: (e: Event, g: State) => latest.current.onStartShouldSetPanResponder?.(e, g) ?? false,
      onMoveShouldSetPanResponder: (e: Event, g: State) => latest.current.onMoveShouldSetPanResponder?.(e, g) ?? false,
      onMoveShouldSetPanResponderCapture: (e: Event, g: State) =>
        latest.current.onMoveShouldSetPanResponderCapture?.(e, g) ?? false,
      onPanResponderGrant: (e: Event, g: State) => latest.current.onPanResponderGrant?.(e, g),
      onPanResponderMove: (e: Event, g: State) => latest.current.onPanResponderMove?.(e, g),
      onPanResponderRelease: (e: Event, g: State) => latest.current.onPanResponderRelease?.(e, g),
      onPanResponderTerminate: (e: Event, g: State) => latest.current.onPanResponderTerminate?.(e, g),
      onPanResponderTerminationRequest: (e: Event, g: State) =>
        latest.current.onPanResponderTerminationRequest?.(e, g) ?? true,
    });
  }
  return responder.current;
}
