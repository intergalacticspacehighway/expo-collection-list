import { publicTextInputState, type TextInputStateLike } from './publicTextInputState';

// React Native's `TextInputState` knows every mounted text input, as a `ScrollView` uses it for
// `keyboardShouldPersistTaps`. The public `TextInput.State` is the fallback.
function loadTextInputState(): TextInputStateLike {
  try {
    const state = require('react-native/Libraries/Components/TextInput/TextInputState').default;
    if (
      typeof state?.currentlyFocusedInput === 'function' &&
      typeof state?.blurTextInput === 'function' &&
      typeof state?.isTextInput === 'function'
    ) {
      return state;
    }
  } catch {
    // Use the public API.
  }
  return publicTextInputState();
}

const TextInputState: TextInputStateLike = loadTextInputState();
export default TextInputState;
