# expo-collection-list

A vertical list for Expo and React Native, backed by `UICollectionView` on iOS and `RecyclerView` on Android. Items that scroll into view render in the same frame, so the list does not show blank items, even when you scroll very fast.

- Items can be any React Native views, with any height. You do not give item heights.
- The API follows `FlatList`. On web, `CollectionList` renders a `FlatList`.

## Requirements

| | Version |
| --- | --- |
| Expo SDK | 58 or later |
| React Native | 0.88 or later (0.89 or later for no blank items on iOS) |
| iOS | 16.4 or later |

## Install

The package is not on npm. Install it from GitHub. It has native code, so use a development build, not Expo Go.

```sh
npm install github:intergalacticspacehighway/expo-collection-list
npx expo prebuild
```

## Usage

```tsx
import { CollectionList, type CollectionListMethods } from 'expo-collection-list';

const listRef = useRef<CollectionListMethods>(null);

<CollectionList
  data={messages}
  keyExtractor={(message) => message.id}
  estimatedItemSize={80}
  ref={listRef}
  renderItem={({ item }) => <Message message={item} />}
  style={{ flex: 1 }}
/>;

listRef.current?.scrollToIndex({ index: 0 });
```

### Props

| Prop | Default | Description |
| --- | --- | --- |
| `data`, `renderItem` | (required) | As in `FlatList`. |
| `keyExtractor` | `item.key`, `item.id`, then the index | Stable keys are needed for pagination at the start. |
| `estimatedItemSize` | `50` | Height of items that are not measured yet. |
| `initialNumToRender` | `10` | Items in the first render. |
| `initialScrollIndex` | | Item at the top when the list first shows. |
| `initialScrollAtEnd` | `false` | Opens at the end of the content, as a chat does, also when the last item is taller than the list. Replaces `initialScrollIndex`. |
| `prerenderRatio` | `1` | How far to render above and below the screen, in screen heights. |
| `stickyHeaderIndices` | | Items that stick to the top, as in `ScrollView`. Give them an opaque background. |
| `ItemSeparatorComponent` | | Rendered between items. Gets `leadingItem`. |
| `ListHeaderComponent`, `ListFooterComponent`, `ListEmptyComponent` | | As in `FlatList`. Also `ListHeaderComponentStyle` and `ListFooterComponentStyle`. |
| `onEndReached`, `onStartReached` | | Called when the end or the start is near. See [Pagination](#pagination). |
| `onEndReachedThreshold`, `onStartReachedThreshold` | `2` | In visible lengths of the list. |
| `onViewableItemsChanged`, `viewabilityConfig` | | As in `FlatList`. `waitForInteraction` is not supported. |
| `autoscrollToEndThreshold` | | For a chat: when the list is within this distance (dp) of the end, it stays at the end when items are added. |
| `onScroll`, `onScrollBeginDrag`, `onScrollEndDrag`, `onMomentumScrollBegin`, `onMomentumScrollEnd`, `scrollEventThrottle` | | As in `ScrollView`, with the same payloads. |
| `initialScrollOffset` | | Content offset when the list first shows, if there is no `initialScrollIndex`. |
| `onLoad` | | Called once, when the list has its first position and the items on the screen are mounted. |
| `extraData` | | As in `FlatList`: a new value renders the items again. |
| `contentContainerStyle` | | Only padding is used. |
| `keyboardDismissMode`, `keyboardShouldPersistTaps` | `'none'`, `'always'` | As in `ScrollView`. Note the `keyboardShouldPersistTaps` default. |
| `contentInset`, `scrollIndicatorInsets`, `automaticallyAdjustsScrollIndicatorInsets`, `contentInsetAdjustmentBehavior` | | iOS only, as in `ScrollView`. Only `top` and `bottom` insets. `contentInsetAdjustmentBehavior` defaults to `'never'`. |
| `showsVerticalScrollIndicator`, `onLayout`, `onTouchStart`, `onTouchMove`, `onTouchEnd`, `onTouchCancel`, `style`, `testID` | | Give the list a size, for example `{ flex: 1 }`. |

### Methods

| Method | Description |
| --- | --- |
| `scrollToIndex({ index, animated?, viewPosition?, viewOffset? })` | As in `FlatList`. `animated` defaults to `true`. |
| `scrollToItem({ item, animated?, viewPosition?, viewOffset? })` | As in `FlatList`. |
| `scrollToEnd({ animated? })` | Scrolls to the end. |
| `scrollToOffset({ offset, animated? })` | Scrolls to a content offset. |
| `getScrollableNode()`, `getNativeScrollRef()` | The native view that scrolls. |

### Scroll events

The list sends the same scroll events as a `ScrollView`, so Reanimated's `useAnimatedScrollHandler` works:

```tsx
const AnimatedCollectionList = Animated.createAnimatedComponent(CollectionList);

const onScroll = useAnimatedScrollHandler((event) => {
  scrollY.value = event.contentOffset.y;
});

<AnimatedCollectionList data={data} renderItem={renderItem} onScroll={onScroll} />;
```

### Pagination

`onEndReached` and `onStartReached` work as in `FlatList`, and need no `onScroll` prop. When items are added at the start of `data`, the items on the screen stay in place, so a chat can load older messages above the screen.

```tsx
<CollectionList
  data={messages}
  keyExtractor={(message) => message.id}
  renderItem={renderItem}
  initialScrollAtEnd
  onStartReached={loadOlderMessages}
  onEndReached={loadNewerMessages}
  autoscrollToEndThreshold={100}
/>
```

## How it works

1. **Native scrolls.** `UICollectionView` or `RecyclerView` controls scrolling and item positions, with the measured height of each rendered item and an estimate for the others.
2. **React renders a range.** React renders only the items that native asks for. Native moves each item view into the cell for its index.
3. **No blank items.** When an item on the screen is not rendered, native sends a synchronous event, and React mounts the item before the frame shows. Items near the screen render ahead of time in a React transition.
4. **No jumps.** When an item's real height replaces its estimate, the scroll position moves by the same amount.
5. **Touches work as in a `ScrollView`.** Native gives React Native the real position of each cell, so `measure`, `measureInWindow`, `Pressable` and `TextInput` work. A drag that scrolls the list cancels the press under the finger.

## Example app

The [`example`](example) app has nine lists: Chat (10,000 messages), Feed, Photos, Contacts (sticky headers), Form (text fields), Inbox (keyboard, padding and insets), Store (carousels), Pages (pagination at both ends) and Scroll events (Reanimated). It uses the Expo SDK 59 canary with React Native 0.89.

```sh
npm install   # in the repository root
cd example && npm install
npx expo run:ios       # or: npx expo run:android
```

## Tests

The example app has end-to-end tests in [`example/e2e`](example/e2e), with the [e2e](https://e2e.com) runner. They use only locators, so they need no AI model. They check the chat (open at the end, no overlap, stick to the end), sticky headers, pagination, scroll methods, keyboard taps and drags, content padding and insets, separators, `measure`, touches in items, and the number of mounted items and views. Run them before and after a change.

Build a Release app and install it first:

```sh
cd example
npx expo run:ios --configuration Release   # or: npx expo run:android --variant release
npm run e2e:ios                            # or: npm run e2e:android
```

- With more than one device, set `E2E_IOS_DEVICE` or `E2E_ANDROID_DEVICE`. For a different app ID, set `E2E_IOS_BUNDLE_ID` or `E2E_ANDROID_PACKAGE`.
- Do not install two apps with the `expo.modules.collectionlist.example` URL scheme on one device.

## Performance

The Feed example compared with a plain native list (UIKit `UICollectionView`, or `RecyclerView` with Android views), scrolled with 10 flings in 16 seconds, in Release builds:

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

- Devices: iPhone 15 Pro Max (120 Hz) and Pixel 9a (60 Hz). Memory is `phys_footprint` on iOS and PSS on Android.
- These speeds are higher than a finger fling. At 8,000 dp/s (the fastest fling on the Pixel 9a), Android had 0 dropped frames and 0 blank frames.
- The iOS numbers are from the same design in a React Native core branch, in RNTester.

## Limitations

- **Android:** React Native renders a synchronous event one frame or more later, so very fast scrolls can show blank items.
- **iOS on React Native 0.88:** very fast flings can show blank items. React Native 0.89 fixes this.
- **Items outside the rendered range unmount**, as in `FlatList`. Keep item state outside the item.
- **Keyboard:** the list does not move for the keyboard. When a focused `TextInput` scrolls far away, it unmounts and the keyboard closes, with no `onBlur`.
- **Pagination:** only items added at the start of `data` keep their position.
- **Not supported:** horizontal, inverted and section lists, `RefreshControl`, `onScrollToTop`, components that need a real `ScrollView`, `StickyHeaderComponent` and `invertStickyHeaders`.

## License

MIT
