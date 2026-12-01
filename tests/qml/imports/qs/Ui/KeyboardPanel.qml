import QtQuick

Item {
  id: root
  property Item anchorItem: null
  property var owner: null
  property var bar: null
  property bool open: false
  property Item focusTarget: null
  property int contentWidth: 400
  property int contentHeight: 400
  width: contentWidth
  height: contentHeight

  function fittedContentWidth(w) { return Math.round(w) }
  function fittedContentHeight(h) { return Math.round(h) }
}
