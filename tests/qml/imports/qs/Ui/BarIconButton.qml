import QtQuick

Item {
  id: root
  property var bar: null
  property Component iconComponent: null
  property string labelText: ""
  property string tooltipText: ""
  property real fixedWidth: -1
  property real fontSize: 13
  readonly property real canvasSize: 16
  readonly property real slotSize: 28
  readonly property bool vertical: false
  signal pressed(int buttonCode)
  implicitWidth: fixedWidth > 0 ? fixedWidth : 120
  implicitHeight: 28

  Loader {
    sourceComponent: root.iconComponent
    width: 16
    height: 16
  }
}
