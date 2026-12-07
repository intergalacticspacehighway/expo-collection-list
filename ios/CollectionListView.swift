// Copyright (c) intergalacticspacehighway. MIT license.

import ExpoModulesCore

/// The native view of `<CollectionList>`. `ECLCollectionListController` does the work.
class CollectionListView: ExpoView {
  let onRenderRangeChange = EventDispatcher()
  // The controller sends the scroll events through the Fabric event emitter.
  let onScroll = EventDispatcher()
  let onScrollBeginDrag = EventDispatcher()
  let onScrollEndDrag = EventDispatcher()
  let onMomentumScrollBegin = EventDispatcher()
  let onMomentumScrollEnd = EventDispatcher()
  let onEndReached = EventDispatcher()
  let onStartReached = EventDispatcher()
  let onViewableRangeChange = EventDispatcher()
  let onListLoad = EventDispatcher()
  private(set) lazy var controller = ECLCollectionListController(hostView: self)

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    _ = controller
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    guard let cell = childComponentView as? CollectionListCellView else {
      assertionFailure("Children of <CollectionList> must be <CollectionListCell>.")
      return
    }
    cell.controller = controller
    controller.mountCell(cell)
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    guard let cell = childComponentView as? CollectionListCellView else {
      childComponentView.removeFromSuperview()
      return
    }
    cell.controller = nil
    controller.unmountCell(cell)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    controller.hostDidLayoutSubviews()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    controller.hostDidMoveToWindow()
  }
}

/// The native view of one rendered item.
class CollectionListCellView: ExpoView, ECLCollectionListCell {
  private(set) var itemIndex: Int = -1
  weak var controller: ECLCollectionListController?

  func setItemIndex(_ index: Int) {
    guard index != itemIndex else {
      return
    }
    itemIndex = index
    controller?.cellDidChangeIndex(self)
  }

  // Fabric sets `center` and `bounds` to lay out the view.
  override var bounds: CGRect {
    didSet {
      if bounds.size.height != oldValue.size.height {
        controller?.cellDidChangeHeight(self)
      }
    }
  }

  override var frame: CGRect {
    didSet {
      if frame.size.height != oldValue.size.height {
        controller?.cellDidChangeHeight(self)
      }
    }
  }
}
