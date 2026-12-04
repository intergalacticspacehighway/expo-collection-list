# expo-collection-list

A vertical list for Expo and React Native, backed by `UICollectionView` on iOS and `RecyclerView` on Android. Items that scroll into view render in the same frame, so the list does not show blank items, even when you scroll very fast.

- Items can be any React Native views, with any height. You do not give item heights.
- iOS and Android. On web, `CollectionList` renders a `FlatList` with the same props.
- Needs the New Architecture (Fabric).

## Requirements

| | Version |
| --- | --- |
| Expo SDK | 58 or later |
| React Native | 0.88 or later. 0.89 or later is better (see [Limitations](#limitations)). |
| iOS | 16.4 or later |
| Android | The minimum SDK of your React Native version |

## Install

The package is not on npm. Install it from GitHub (the repository is private, so you need access to it):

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
| `showsVerticalScrollIndicator` | `boolean` | `true` | |
| `style` | `StyleProp<ViewStyle>` | | Give the list a size, for example `{ flex: 1 }`. |
| `testID` | `string` | | |

### Methods

| Method | Description |
| --- | --- |
| `scrollToIndex({ index, animated? })` | Scrolls so that the item at `index` is at the top. `animated` defaults to `true`. Without animation, the list moves to the item again after the item's real height is known. |

## How it works

1. **Native side scrolls.** A `UICollectionView` (iOS) or a `RecyclerView` (Android) controls scrolling, cell reuse and item positions. It uses the measured height of each rendered item and an estimate for the other items.
2. **JavaScript side renders some items.** React renders only the index range that native asks for. Each item renders inside a native cell view. Native moves that view into the `UICollectionViewCell` or `RecyclerView` item for its index.
3. **Native asks for items in two ways:**
   - **Sync:** an item on screen is not rendered yet. Native sends a synchronous event (`EventEmitter::experimental_flushSync`, with a discrete event priority). React renders and mounts the item on the main thread before the frame shows. This is why the list does not show blank items.
     On Android, React Native runs a synchronous event in a later frame callback. The list runs that event beat immediately, so the item mounts in the same frame (see [Limitations](#limitations)).
   - **Async:** items above and below the screen render in a React transition. This work does not block scrolling, so most items are ready before they come into view.
4. **No jumps.** When the real height of an item replaces its estimate, the list moves the scroll position by the same amount. The items on screen stay in place.

## Example app

The [`example`](example) folder has a feed with 5,000 items. The items have text of different lengths, some images and a like button.

```sh
npm install            # in the repository root, builds the module
cd example
npm install
npx expo run:ios       # or: npx expo run:ios --configuration Release
npx expo run:android   # or: npx expo run:android --variant release
```

## Performance

### iOS

I measured the same design as part of a React Native core branch, on an iPhone 15 Pro Max at 120 Hz. The test compared it with a plain UIKit `UICollectionView` list that sets cell frames by hand. An in-app driver did 10 flings in 16 seconds, with no finger.

| Peak scroll speed | List | Dropped frames | Blank frames | Peak memory |
| --- | --- | --- | --- | --- |
| 30,000 pt/s | Plain UIKit | 0 of 1,920 | 0 | 24 MB |
| 30,000 pt/s | CollectionList | 0 of 1,920 | 0 | 57 MB |
| 60,000 pt/s | Plain UIKit | 0 | 0 | 25 MB |
| 60,000 pt/s | CollectionList | 10 to 19 | 0 | 70 MB |

These numbers are for the React Native core version, not for this Expo module. That version also has a text layout cache in React Native's `RCTTextLayoutManager`, which this package does not include. Measure your own items on a real device.

### Android

I measured this module with the example app (Release build, React Native 0.88) on a Pixel 9a. The display reported 60 Hz. An in-app driver did 10 flings in 16 seconds at the maximum fling speed of the device (21,000 px/s). A check in `RecyclerView` drawing counted each frame in which an item on screen had no rendered content.

| `prerenderRatio` | Sync event beat | Frames | Dropped frames | Blank frames |
| --- | --- | --- | --- | --- |
| 1 (default) | Run immediately (this module) | 958 | 1 | 0 |
| 0.1 | React Native default timing | 958, 959 | 0, 0 | 18, 14 |
| 0.1 | Run immediately (this module) | 956, 958 | 2, 1 | 6, 4 |

A `prerenderRatio` of 0.1 makes the list depend on sync requests. It shows how the sync path works when items are not rendered ahead of time.

## Limitations

- **iOS and Android only.** Web renders a `FlatList`.
- **React Native 0.88 on iOS:** a sync request that comes from scrolling renders in the same frame. A request that comes from a layout change (for example, a change in the list's size) can render one frame late. React Native 0.89 renders both in the same frame.
- **Android, sync timing:** React Native runs a synchronous event beat in its next `TIMERS_EVENTS` frame callback. To render in the same frame, the list runs the beat immediately. It gets the beat listener from a private field of `FabricUIManager` with reflection. If a React Native version changes that field, the list falls back to React Native's timing, and items can show blank for one or more frames.
- **Android on React Native 0.88:** if an asynchronous event beat is already waiting for the JavaScript thread, React Native does not run the sync beat until that beat runs. In the test above, each run of blank frames started one or two frames after an asynchronous request. React Native 0.89 changes `EventBeat` so that a sync request does not wait for an asynchronous beat. I did not test this module with React Native 0.89.
- **Items outside the rendered range unmount**, as in `FlatList`. State inside an item is lost when the item scrolls far away. Keep that state outside the item.
- **Not tested yet:** horizontal lists, sections, sticky headers, `TextInput` in items, nested scroll views, and inverted lists. These are not supported.
- Each child of the native list must be a list cell. Use `CollectionList`; do not render the native views yourself.

## License

MIT
