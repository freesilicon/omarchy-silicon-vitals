import QtQuick

Item {
  id: root
  property var bar: null
  property Component iconComponent: null
  property string labelText: ""
  property string tooltipText: ""
  signal pressed(int buttonCode)
  implicitWidth: 120
  implicitHeight: 28

  Loader {
    sourceComponent: root.iconComponent
    width: 16
    height: 16
  }
}
