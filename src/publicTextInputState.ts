import { TextInput } from 'react-native';

/** The focused text input, as React Native's `TextInputState` gives it. */
export type TextInputStateLike = {
  currentlyFocusedInput: () => unknown;
  blurTextInput: (input: any) => void;
  isTextInput: (target: unknown) => boolean;
};

/**
 * The public `TextInput.State`. It cannot tell whether a view is a text input, so only the
 * focused input counts as one.
 */
export function publicTextInputState(): TextInputStateLike {
  const state = TextInput.State;
  return {
    currentlyFocusedInput: () => state.currentlyFocusedInput(),
    blurTextInput: (input) => state.blurTextInput(input),
    isTextInput: (target) => target != null && target === state.currentlyFocusedInput(),
  };
}
