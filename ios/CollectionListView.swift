// Copyright (c) intergalacticspacehighway. MIT license.

import ExpoModulesCore

/// The native view of `<CollectionList>`. It is in the content of a React Native `ScrollView`,
/// and its children are the rendered items. `ECLCollectionListController` does the work.
class CollectionListView: ExpoView {
  let onRenderRangeChange = EventDispatcher()
  private(set) lazy var controller = ECLCollectionListController(hostView: self)

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    _ = controller
  }

  // The controller adds an item to the subviews only when it is near the visible rect.
  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    guard let cell = childComponentView as? CollectionListCellView else {
      super.mountChildComponentView(childComponentView, index: index)
      return
    }
    controller.cellDidMount(cell)
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    guard let cell = childComponentView as? CollectionListCellView else {
      super.unmountChildComponentView(childComponentView, index: index)
      return
    }
    controller.cellDidUnmount(cell)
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
  // The controller sets it, and finds changes of the frame.
  weak var controller: ECLCollectionListController?

  func setItemIndex(_ index: Int) {
    guard index != itemIndex else {
      return
    }
    itemIndex = index
    controller?.cellDidChange(self)
  }
}
