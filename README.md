# expo-collection-list

A vertical list for Expo and React Native that renders in a React Native `ScrollView`. A small native view in the scroll view watches the scroll position and asks React for the items that it needs. On iOS, items that scroll into view render in the same frame, so the list does not show blank items, even when you scroll very fast.

- Items can be any React Native views, with any height. You do not give item heights.
- The scroll view is a normal React Native `ScrollView`, and Yoga lays out the items. So `measure`, touches and libraries that work with a `ScrollView` (for example, `KeyboardAwareScrollView` from `react-native-keyboard-controller`) see the real positions of the items.
- iOS and Android. On web, `CollectionList` renders a `FlatList` with the same props.

## Requirements

| | Version |
| --- | --- |
| Expo SDK | 58 or later |
| React Native | 0.88 or later. Use 0.89 or later for no blank items on iOS (see [Limitations](#limitations)). |
| iOS | 16.4 or later |
| Android | The minimum SDK of your React Native version |

## Install

The package is not on npm. Install it from GitHub:

```sh
npm install github:intergalacticspacehighway/expo-collection-list
npx expo prebuild   # or: npx expo run:ios, npx expo run:android
```

npm builds the JavaScript (`build/`) when it installs the package from Git. The package has native code, so it does not work in Expo Go. Use a development build.

## Usage

```tsx
import { CollectionList, type CollectionListMethods } from 'expo-collection-list';
import { useRef } from 'react';
import { Text, View } from 'react-native';

type Message = { id: string; text: string };

export function Messages({ messages }: { messages: Message[] }) {
  const listRef = useRef<CollectionListMethods>(null);

  return (
    <CollectionList
      data={messages}
      keyExtractor={(message) => message.id}
      estimatedItemSize={80}
      ref={listRef}
      renderItem={({ item }) => (
        <View style={{ padding: 12 }}>
          <Text>{item.text}</Text>
        </View>
      )}
      style={{ flex: 1 }}
    />
  );
}

// Later: listRef.current?.scrollToIndex({ index: 0, animated: true });
```

### Props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `data` | `readonly T[]` | (required) | The items. |
| `renderItem` | `({ item, index }) => ReactNode` | (required) | Renders one item. |
| `keyExtractor` | `(item, index) => string` | `item.key`, then `item.id`, then the index | A stable key for each item. |
| `estimatedItemSize` | `number` | `50` | Height for items that are not measured yet. After some items render, the list uses their mean height. |
| `initialNumToRender` | `number` | `10` | Items to render before the list asks for items. |
| `prerenderRatio` | `number` | `1` | How far to render ahead of the screen, above and below, in screen heights. |
| `renderScrollComponent` | `(props: ScrollViewProps) => ReactElement` | a `ScrollView` | Renders the scroll view. The element must render a React Native `ScrollView`, for example `(props) => <KeyboardAwareScrollView {...props} />`. The list adds its ref and its children. |
| `ScrollView` props | | | Other props go to the scroll view, for example `style`, `contentContainerStyle`, `onScroll` and `showsVerticalScrollIndicator`. `horizontal` is not supported. |

### Methods

| Method | Description |
| --- | --- |
| `scrollToIndex({ index, animated? })` | Scrolls so that the item at `index` is at the top. `animated` defaults to `true`. The list moves to the item again after the item's real height is known. |
| `scrollToEnd({ animated? })` | Scrolls to the last item. |
| `scrollToOffset({ offset, animated? })` | Scrolls the scroll view to a content offset. |
| `getScrollRef()` | Returns the ref of the scroll view. |

## How it works

1. **The scroll view scrolls.** The list renders a React Native `ScrollView`. Its content is one native list view, and the children of the list view are the rendered items. Yoga lays out the items one below the other.
2. **Space for the other items.** The list view has padding above and below the rendered items. The padding is the measured height of the items that are not rendered, with the mean height as the estimate for items that were never rendered. Native gives JavaScript the padding with each range of items.
3. **Native asks for items in two ways:**
   - **Sync:** the rendered items do not cover the screen. Native sends a synchronous event (`EventEmitter::experimental_flushSync`, with a discrete event priority). On iOS, React renders and mounts the items on the main thread before the frame shows. On Android, React Native renders a synchronous event in a later frame (see [Limitations](#limitations)).
   - **Async:** items above and below the screen render in a React transition. This work does not block scrolling, so most items are ready before they come into view.
   - Rendered items far from the screen unmount, as in `FlatList`.
4. **No jumps.** When an item above the screen changes height (for example, when its real height replaces the estimate), native moves the scroll position by the same amount in the same frame. The items on screen stay in place.
5. **iOS: items go into the window only near the screen.** A view that goes into or out of a window takes much time (for example, each `UISwitch`). So, as in a `UICollectionView`, a rendered item goes into the list view only when it is less than half a screen from the screen, and goes out of it when it is more than one screen away. The list view also does not send the scroll view's clipping pass (for `removeClippedSubviews`) to its items, because that pass visits every view in every item.

## Example app

The [`example`](example) folder has an Expo app with six lists. Each list is one `CollectionList`. The app uses the Expo SDK 59 canary with React Native 0.89, because React Native 0.89 is needed for no blank items on iOS.

| Example | What it tests |
| --- | --- |
| Chat | 10,000 messages that open at the newest message. Bubbles of different sizes, replies and a date header for each day. `scrollToIndex` to the end. |
| Feed | 5,000 posts with text of different lengths, network images in 40% of the posts and a like button. |
| Photos | 12,000 network photos in rows of three, with a header for each month. The list has one column, so each item is a row of photos. |
| Contacts | 20,000 short rows with a `Switch`, and a header for each letter. Many items fit on the screen, so each frame needs more new items. |
| Form | 500 text fields: single line, email, number and multiline fields that grow as you type. |
| Store | Horizontal carousels in list items, large banners and ranked app rows. |

```sh
npm install            # in the repository root, builds the module
cd example
npm install
npx expo run:ios       # or: npx expo run:ios --configuration Release
npx expo run:android   # or: npx expo run:android --variant release
```

The app opens a list of the examples. A link such as `expo.modules.collectionlist.example://photos` opens one example directly (`chat`, `feed`, `photos`, `contacts`, `form` or `store`).

## Performance

An in-app driver scrolled each example with 10 flings in 16 seconds, with no finger. In each fling, the speed starts at the peak and falls to 5% of it in 1.6 seconds. The table compares this list with the earlier version of this package, which used a `UICollectionView` on iOS. All builds were Release builds of the [example app](#example-app), with network images.

iOS, dropped frames (blank frames were 0 in all runs, except one run with 4 frames that had a 4 pt gap):

| Example | 8,000 pt/s | 30,000 pt/s | 60,000 pt/s | `UICollectionView` version (8,000 / 30,000 / 60,000) |
| --- | --- | --- | --- | --- |
| Chat | 7 | 30 | 51 | 13 / 16 / 56 |
| Feed | 23 | 36 | 50 (4 blank) | 10 / 11 / 27 |
| Photos | 17 | 17 | 11 | 10 / 9 / 7 |
| Contacts | 32 | 47 | 98 | 18 / 45 / 74 |
| Store | 36 | 28 | 30 | 12 / 24 / 33 |
| Form | 100 | 39 | 53 | not measured |

Android, dropped frames and blank frames:

| Example | 8,000 dp/s | 30,000 dp/s | 60,000 dp/s |
| --- | --- | --- | --- |
| Chat | 0, 0 blank | 13, 20 blank | 44, 47 blank |
| Feed | 0, 0 blank | 4, 3 blank | 9, 26 blank |
| Photos | 0, 0 blank | 1, 5 blank | 5, 17 blank |
| Contacts | 4, 0 blank | 114, 34 blank | 226, 82 blank |
| Store | 2, 0 blank | 60, 15 blank | 174, 80 blank |
| Form | 0, 0 blank | 12, 8 blank | 10, 13 blank |

For comparison, the `RecyclerView` version of this package had these results for the Feed example, with colored boxes in place of images: 0 dropped and 0 blank at 8,000 dp/s, 0 dropped and 14 to 21 blank at 30,000 dp/s, and 2 to 3 dropped and 92 to 96 blank at 60,000 dp/s. The other Android examples were not measured with the `RecyclerView` version.

- **Devices:** iOS: iPhone 15 Pro Max at 120 Hz (about 1,900 frames in a run). Android: Pixel 9a at 60 Hz (about 960 frames in a run), because the display setting of the phone limits it to 60 Hz.
- **Dropped frames:** vsyncs that the main thread missed while the list scrolled.
- **Blank frames:** frames in which a part of the screen had no rendered item.
- **Scroll speed:** 30,000 and 60,000 are higher than a finger fling. The fastest fling on the Pixel 9a is about 8,000 dp/s. At 60,000 dp/s on Android, the list moves more than one screen in each frame.
- **Peak memory on iOS** (`phys_footprint`): 48 to 136 MB, depending on the example and the speed.
- **Feed on iOS:** most of the long frames decode JPEG images in the Core Animation commit. React Native's `Image` does this decode, not the list.

Measure your own items on a real device.

## Limitations

- **iOS and Android only.** Web renders a `FlatList`.
- **iOS on React Native 0.88:** a synchronous request during layout renders one frame late, so very fast flings can show blank items. React Native 0.89 fixes this.
- **Android, sync timing:** React Native renders a synchronous event in its next `TIMERS_EVENTS` frame callback, so an item that needs a sync request can show blank for one or more frames. The list asks for half a screen more in the direction of the scroll to make this less frequent. It matters when prerendering cannot keep up, for example at very high scroll speeds (see [Performance](#performance)), with a low `prerenderRatio`, with a busy JavaScript thread or on a slow device.
- **Items outside the rendered range unmount**, as in `FlatList`. State inside an item is lost when the item scrolls far away. Keep that state outside the item.
- **iOS: rendered items far from the screen are not in the window.** VoiceOver does not find them, and a `TextInput` in them cannot get focus until they come near the screen. A focused `TextInput` stays in the window until its item unmounts.
- **iOS: `removeClippedSubviews` in an item** clips only when the item lays out, not when the list scrolls.
- **Space for items that were never rendered is an estimate.** The scroll indicator and the content size change when real heights replace the estimate.
- **Not tested yet:** `measure` and `Pressable` positions in items on a device, `react-native-keyboard-controller`, horizontal lists, sections, sticky headers, nested scroll views and inverted lists.

## License

MIT
