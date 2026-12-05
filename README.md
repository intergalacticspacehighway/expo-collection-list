# expo-collection-list

A vertical list for Expo and React Native, backed by `UICollectionView` on iOS and `RecyclerView` on Android. Items that scroll into view render in the same frame, so the list does not show blank items, even when you scroll very fast.

- Items can be any React Native views, with any height. You do not give item heights.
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
| `initialScrollIndex` | `number` | | Index of the item at the top of the list when it first shows, as in a `FlatList`. The first render starts at this item, and the first frame shows it, so you do not need `scrollToIndex` after mount. For a chat, use `data.length - 1`. The list uses the value only for its first layout. iOS and Android only. |
| `prerenderRatio` | `number` | `1` | How far to render ahead of the screen, above and below, in screen heights. |
| `showsVerticalScrollIndicator` | `boolean` | `true` | |
| `stickyHeaderIndices` | `number[]` | | Indices of the items that stick to the top of the list, as in a `ScrollView`. See [Sticky headers](#sticky-headers). |
| `ItemSeparatorComponent` | `ComponentType<{ leadingItem }>` | | Rendered between two items, as in a `FlatList`. `leadingItem` is the item above the separator. It is not rendered after the last item. |
| `autoscrollToEndThreshold` | `number` | | For a chat: when the end of the list is within this distance of the bottom (in dp), and items are added at the end or the last item grows, the list stays at the end. When the user scrolls up to older items, the list does not move. Off when not set. iOS and Android only. |
| `ListHeaderComponent` | component or element | | Rendered above the first item. |
| `ListHeaderComponentStyle` | `StyleProp<ViewStyle>` | | Style of the view around the header. |
| `ListFooterComponent` | component or element | | Rendered below the last item. |
| `ListFooterComponentStyle` | `StyleProp<ViewStyle>` | | Style of the view around the footer. |
| `ListEmptyComponent` | component or element | | Rendered in place of the items when `data` is empty. The header and the footer still show. |
| `onEndReached` | `({ distanceFromEnd }) => void` | | Called when the end of the content comes within `onEndReachedThreshold`. See [Pagination](#pagination). |
| `onEndReachedThreshold` | `number` | `2` | Distance from the end, in visible lengths of the list, at which `onEndReached` is called. |
| `onStartReached` | `({ distanceFromStart }) => void` | | Called when the start of the content comes within `onStartReachedThreshold`. See [Pagination](#pagination). |
| `onStartReachedThreshold` | `number` | `2` | Distance from the start, in visible lengths of the list, at which `onStartReached` is called. |
| `onViewableItemsChanged` | `({ viewableItems, changed }) => void` | | Called when the viewable items change, as in a `FlatList`. Each token has `item`, `key`, `index` and `isViewable`. The header, the footer and the empty component are not items. |
| `viewabilityConfig` | `{ itemVisiblePercentThreshold?, viewAreaCoveragePercentThreshold?, minimumViewTime? }` | | When an item is viewable, as in a `FlatList`. Without a threshold, an item is viewable when any part of it is on the screen. A fully visible item is always viewable. `waitForInteraction` is not supported. |
| `onScroll` | `(event) => void` | | Called for each scroll. The event is the same as a `ScrollView` scroll event (`contentOffset`, `contentSize`, `layoutMeasurement`, `contentInset`, `zoomScale`). It can also be a Reanimated scroll handler (see [Scroll events](#scroll-events)). |
| `onScrollBeginDrag` | `(event) => void` | | Called when the user starts to drag the list. |
| `onScrollEndDrag` | `(event) => void` | | Called when the user stops dragging the list. The event also has `velocity`. |
| `onMomentumScrollBegin` | `(event) => void` | | Called when the momentum scroll starts after a drag. |
| `onMomentumScrollEnd` | `(event) => void` | | Called when the momentum scroll or an animated scroll stops. |
| `scrollEventThrottle` | `number` | `0` | Minimum time between two `onScroll` events, in milliseconds, as in a `ScrollView`. `0` sends an event for each frame. |
| `style` | `StyleProp<ViewStyle>` | | Give the list a size, for example `{ flex: 1 }`. |
| `testID` | `string` | | |

### Methods

| Method | Description |
| --- | --- |
| `scrollToIndex({ index, animated?, viewPosition?, viewOffset? })` | Scrolls to the item at `index`, as in a `FlatList`. `viewPosition` 0 (the default) puts the item at the top, 0.5 in the middle and 1 at the bottom. `viewOffset` moves the item down by that distance. `animated` defaults to `true`. Without animation, the list moves to the item again after the item's real height is known. |
| `scrollToItem({ item, animated?, viewPosition?, viewOffset? })` | The same as `scrollToIndex`, for the index of `item` in `data`. |
| `scrollToEnd({ animated? })` | Scrolls to the end of the list. The footer shows at the bottom. |
| `scrollToOffset({ offset, animated? })` | Scrolls to a distance from the top of the content. |
| `getScrollableNode()` | Returns the native view that scrolls and sends the scroll events. |
| `getNativeScrollRef()` | The same as `getScrollableNode()`. |

As with a `ScrollView`, the ref is the native view of the list, with these methods added. So `findNodeHandle(ref)` gives the view that sends the scroll events.

### Scroll events

The list sends the scroll events of a React Native `ScrollView`, with the same event names and payloads. So code that reads `ScrollView` events works with the list:

- JavaScript props: `onScroll`, `onScrollBeginDrag`, `onScrollEndDrag`, `onMomentumScrollBegin` and `onMomentumScrollEnd`.
- Reanimated: `useAnimatedScrollHandler` receives the events on the UI thread.
- `Animated.event` with `useNativeDriver: true`. The list sends the events for it, as a `ScrollView` does, but this is not tested yet.

```tsx
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';

const AnimatedCollectionList = Animated.createAnimatedComponent(CollectionList);

function List() {
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
    onEndDrag: (event) => {
      console.log('velocity', event.velocity?.y);
    },
  });
  return <AnimatedCollectionList data={data} renderItem={renderItem} onScroll={onScroll} />;
}
```

The [Scroll events example](example/examples/ScrollEventsExample.tsx) uses Reanimated and the JavaScript props, and shows each event in a log.

### Sticky headers

`stickyHeaderIndices` pins items to the top of the list, as in a `ScrollView`. When the list scrolls past a sticky item, the item stays at the top. The next sticky item pushes it up.

```tsx
const stickyHeaderIndices = rows.flatMap((row, index) => (row.type === 'letter' ? [index] : []));

<CollectionList data={rows} renderItem={renderItem} stickyHeaderIndices={stickyHeaderIndices} />;
```

Each platform pins the item in its native layout, so the pinned item moves in the same frame as the scroll:

- **iOS:** the custom `UICollectionViewLayout` moves the attributes of the pinned item to the top of the visible rect, as `UICollectionViewFlowLayout` does with `sectionHeadersPinToVisibleBounds`.
- **Android:** the `LinearLayoutManager` adds a second `RecyclerView` item for the pinned index and lays it out at the top, as `StickyHeadersLinearLayoutManager` (Doist) does. The pinned item is a child of the `RecyclerView`, so a drag that starts on it scrolls the list.
- **JavaScript:** the list also renders the sticky item above the rendered range, so that the pinned item is always rendered.

Give a sticky item an opaque background. The items below it scroll under it.

The [Contacts example](example/examples/ContactsExample.tsx) pins a header for each letter.

### Pagination

`onEndReached` and `onStartReached` work as in a `FlatList`. Native code checks the distance to each edge on each scroll and after each layout, so they need no `onScroll` prop.

- The list calls each callback once when its edge comes within the threshold.
- It calls the callback again when the number of items changes while the edge is still near, or when the list scrolls away from the edge and back. So a callback that adds items is called again until the edge is far enough.
- The list does not call them when `data` is empty, and not before it goes to `initialScrollIndex`.

When items are added at the start of `data`, the items on the screen keep their position, as with `maintainVisibleContentPosition`. The list finds the old first item in the new `data` by its key, so `keyExtractor` must give stable keys. Native code moves the measured heights by the number of new items, and keeps the first old item on the screen in place. So a chat can load older messages above the screen while the user reads.

```tsx
<CollectionList
  data={messages}
  keyExtractor={(message) => message.id}
  renderItem={renderItem}
  initialScrollIndex={messages.length - 1}
  onStartReached={loadOlderMessages} // adds items at the start of `messages`
  onEndReached={loadNewerMessages} // adds items at the end
  ListHeaderComponent={hasOlder ? <ActivityIndicator /> : null}
/>
```

The [Pages example](example/examples/PaginationExample.tsx) loads pages at both ends, with a header, a footer, an empty component and `onViewableItemsChanged`.

## How it works

1. **Native side scrolls.** A `UICollectionView` (iOS) or a `RecyclerView` (Android) controls scrolling, cell reuse and item positions. It uses the measured height of each rendered item and an estimate for the other items.
2. **JavaScript side renders some items.** React renders only the index range that native asks for. Each item renders inside a native cell view. Native moves that view into the `UICollectionViewCell` or `RecyclerView` item for its index.
3. **Native asks for items in two ways:**
   - **Sync:** an item on screen is not rendered yet. Native sends a synchronous event (`EventEmitter::experimental_flushSync`, with a discrete event priority). React renders and mounts the item on the main thread before the frame shows. This is why the list does not show blank items.
     On Android, React Native renders a synchronous event in a later frame (see [Limitations](#limitations)).
   - **Async:** items above and below the screen render in a React transition. This work does not block scrolling, so most items are ready before they come into view.
4. **No jumps.** When the real height of an item replaces its estimate, the list moves the scroll position by the same amount. The items on screen stay in place.
5. **Real positions for `measure`.** In the React Native layout, every item is at the top of the list, because native code positions the items. Before each frame, native code gives React Native the real position of each mounted cell, relative to the list, through the content origin of the Expo view (`ContentOriginRegistry` in `expo-modules-core`). So `measure` and `measureInWindow` on a view in an item give its position on screen. `Pressable` and `TextInput` use these positions to decide if a touch is still on the view.
6. **A drag takes the touch, as in a `ScrollView`.** When the user drags the list, the view under the finger (for example, a `Pressable` or a `TextInput`) gets a cancel, and no press when the finger lifts. On iOS, the list takes the JavaScript responder on a scroll event while a finger is down. On Android, the `RecyclerView` tells React Native that a native gesture started (`NativeGestureUtil`), or, with the `shouldTriggerResponderTransferOnScrollAndroid` feature flag, the list takes the responder as on iOS.

## Example app

The [`example`](example) folder has an Expo app with eight lists. Each list is one `CollectionList`. The app uses the Expo SDK 59 canary with React Native 0.89, because React Native 0.89 is needed for no blank items on iOS.

| Example | What it tests |
| --- | --- |
| Chat | 10,000 messages that open at the newest message. Bubbles of different sizes, replies and a date header for each day. `initialScrollIndex` opens it at the end. The send button adds a message. `autoscrollToEndThreshold` keeps the list at the end when it is at the end. |
| Feed | 5,000 posts with text of different lengths, network images in 40% of the posts and a like button. |
| Photos | 12,000 network photos in rows of three, with a header for each month. The list has one column, so each item is a row of photos. |
| Contacts | 20,000 short rows with a `Switch`, and a sticky header for each letter. Many items fit on the screen, so each frame needs more new items. |
| Form | 500 text fields: single line, email, number and multiline fields that grow as you type. |
| Store | Horizontal carousels in list items, large banners and ranked app rows. |
| Pages | Items 100 to 139 at the start. `onStartReached` adds 20 older items above the screen and `onEndReached` adds 20 newer items, after a delay. A header and a footer show the loading state, **Clear** shows the empty component, and a line shows the viewable items. A separator shows between two items. Each row is a `Pressable`, and a line shows the last pressed item. Buttons scroll Item 120 to the middle (`scrollToItem` with `viewPosition: 0.5`) and to offset 0 (`scrollToOffset`), and **Measure** shows the `measureInWindow` result of Item 120 and of the list. |
| Scroll events | A Reanimated `useAnimatedScrollHandler` moves a header and a progress bar, and a log shows each scroll event. A button changes to the JavaScript event props. |

```sh
npm install            # in the repository root, builds the module
cd example
npm install
npx expo run:ios       # or: npx expo run:ios --configuration Release
npx expo run:android   # or: npx expo run:android --variant release
```

The app opens a list of the examples. A link such as `expo.modules.collectionlist.example://photos` opens one example directly (`chat`, `feed`, `photos`, `contacts`, `form`, `store`, `pages` or `scroll`).

## Tests

The example app has end-to-end tests in [`example/e2e`](example/e2e). They use the [e2e](https://e2e.com) test runner, which drives an iOS simulator or an Android device or emulator through agent-device. The tests use only locators (test IDs, text and element positions), so they need no AI model and no API key. Run them before and after a change, to find regressions.

| File | What it checks |
| --- | --- |
| `chat.e2e.ts` | Chat opens with the newest message at the bottom of the list. The bubbles have a height and do not overlap, at open, after scrolls to older messages, and after a jump to the top and back to the end. Fewer than 100 items are mounted after the open. A sent message shows at the bottom when the list is at the end. When older messages show, a sent message does not move the list. |
| `contacts.e2e.ts` | The "A" header stays pinned at the top of the list while the list scrolls. After **End**, "Z" is pinned. After **Top**, "A" shows again with its full height. Fewer than 100 items are mounted after the open. |
| `pages.e2e.ts` | When older items load above the screen, an item on the screen stays at the same position. Scrolling up loads the next older page. Scrolling down loads newer pages until the last item and the "No newer items" footer. The first and last viewable items in the text are on the screen. **Clear** shows the empty component with the header and the footer. Item 120 scrolls to the middle, offset 0 shows the header at the top, and **End** shows the footer at the bottom. One separator shows between two items. `measureInWindow` gives the position and height of Item 120 that the screen shows. A press on Item 120 that moves about 6 points sideways calls `onPress`. A drag of about 25 points that scrolls the list does not call `onPress`. |
| `form.e2e.ts` | With the keyboard open for field 0, a drag that starts on field 3 and ends where field 0 was scrolls the list, and field 3 does not take the focus. |
| `examples.e2e.ts` | Each example opens, scrolls and goes back to the home screen. |
| `android-perf.e2e.ts` | Android only. With adb, after Chat or Contacts opens: the app has fewer than 1,000 views (each RecyclerView item is a view), and the idle list draws no more than 2 frames in 2 seconds. |

To count the mounted items, the tests turn on the **Item counters** switch at the bottom of the home screen. The examples then show the counters at the bottom of the screen.

Build a Release app and install it first. The tests use the installed app and do not build it.

```sh
cd example
npx expo run:ios --configuration Release   # or: npx expo run:android --variant release
npm run e2e:ios                            # or: npm run e2e:android
```

- Each platform runs on one device. With more than one booted device, set `E2E_IOS_DEVICE` (a simulator name or UDID) or `E2E_ANDROID_DEVICE` (a serial, such as `emulator-5554`).
- If the build has a different app ID than `app.json`, set `E2E_IOS_BUNDLE_ID` or `E2E_ANDROID_PACKAGE`.
- `npx e2e doctor` checks the setup. Results and a trace for each failure go to `example/.e2e`.
- Do not install two apps with the `expo.modules.collectionlist.example` URL scheme on one device.

The tests do not check frame drops, blank items during fast scrolls, or the look of the items (no screenshot comparison). The iOS tests do not count native cells.

## Performance

Each list was compared with a plain native list that shows the same feed: a plain UIKit `UICollectionView` on iOS, and a plain `RecyclerView` with Android views on Android. An in-app driver scrolled each list with 10 flings in 16 seconds, with no finger. In each fling, the speed starts at the peak and falls to 5% of it in 1.6 seconds. The feed is the Feed example in the [example app](#example-app): each item has an avatar, text of different lengths, media in 40% of items, and a footer. For the test, the media was a colored box in place of a network image, so that image loading did not change the results. All builds were Release builds.

| Platform | Peak scroll speed | List | Dropped frames | Blank frames | Peak memory |
| --- | --- | --- | --- | --- | --- |
| iOS | 30,000 pt/s | Plain UIKit | 0 | 0 | 24 MB |
| iOS | 30,000 pt/s | CollectionList | 0 | 0 | 57 MB |
| iOS | 60,000 pt/s | Plain UIKit | 0 | 0 | 25 MB |
| iOS | 60,000 pt/s | CollectionList | 10 to 19 | 0 | 70 MB |
| Android | 30,000 dp/s | Plain RecyclerView | 0 | 0 | 113 MB |
| Android | 30,000 dp/s | CollectionList | 0 | 14 to 21 | 211 to 217 MB |
| Android | 60,000 dp/s | Plain RecyclerView | 0 | 0 | 120 to 121 MB |
| Android | 60,000 dp/s | CollectionList | 2 to 3 | 92 to 96 | 272 to 281 MB |

- **Devices:** iOS: iPhone 15 Pro Max at 120 Hz (about 1,920 frames in a run). Android: Pixel 9a at 60 Hz (about 960 frames in a run), because the display setting of the phone limits it to 60 Hz.
- **Dropped frames:** vsyncs that the main thread missed while the list scrolled.
- **Blank frames:** frames in which an item on screen had no rendered content.
- **Peak memory:** iOS: peak `phys_footprint`. Android: peak PSS. The two metrics are not the same, so compare a list only with the plain list on the same platform.
- **Scroll speed:** these speeds are higher than a finger fling. The fastest fling on the Pixel 9a is about 8,000 dp/s. At 8,000 dp/s, CollectionList on Android had 0 dropped frames and 0 blank frames.
- **Versions:** the Android numbers are for this module, measured with the Feed example on React Native 0.88. The iOS numbers are for the same design in a React Native core branch, measured with the same feed in RNTester, not for this Expo module. That version also has a text layout cache in React Native's `RCTTextLayoutManager`, which this package does not include.

Measure your own items on a real device.

## Limitations

- **iOS and Android only.** Web renders a `FlatList`.
- **iOS on React Native 0.88:** when a new item changes the layout, the list can ask for more items during layout. React Native 0.88 renders that request one frame late, so very fast flings can show blank items. React Native 0.89 fixes this.
- **Android, sync timing:** React Native renders a synchronous event in its next `TIMERS_EVENTS` frame callback, so an item that needs a sync request can show blank for one or more frames. On React Native 0.88, a sync request also waits for an asynchronous event beat that is already scheduled; React Native 0.89 fixes that part. It matters when prerendering cannot keep up, for example at very high scroll speeds (see [Performance](#performance)), with a low `prerenderRatio`, with a busy JavaScript thread or on a slow device.
- **Items outside the rendered range unmount**, as in `FlatList`. State inside an item is lost when the item scrolls far away. Keep that state outside the item.
- **The element inspector can select the wrong view in the list.** React Native finds the view at a point (`findNodeAtPoint`) from the layout box of each view, and in that layout every item is at the top of the list. `measure` and `measureInWindow` give the real positions (see [How it works](#how-it-works)), but this search does not use them. A fix needs a change in React Native, or item positions in the React Native layout.
- **`TextInput` in items (tested on iOS only):**
  - Typing works, and a multiline field that grows moves the items below it.
  - Text that you keep outside the item stays after the item scrolls far away and comes back.
  - The list does not move for the keyboard, so the keyboard can cover a focused field. Your app must make space for the keyboard.
  - When a focused field scrolls far away, its item unmounts and the keyboard closes. The field does not get `onBlur`.
- **Scroll events:** the list does not send `onScrollToTop`, and it does not support `RefreshControl` or components that need a real `ScrollView` (for example, `KeyboardAwareScrollView`). On Android, the content offset and content size use the estimated height for items that are not rendered.
- **Sticky headers:** `StickyHeaderComponent` and `invertStickyHeaders` are not supported. A sticky item that changes height while it is pinned is not tested.
- **Pagination:** only items added at the start of `data` keep their position. Items inserted in the middle, or removed above the screen, can move the content.
- **Not tested yet:** horizontal lists, sections, nested scroll views, inverted lists, and `TextInput` on Android. These are not supported.
- **`Animated.event` with `useNativeDriver`** is not tested yet.

## License

MIT
