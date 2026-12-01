import QtQuick

BorderSurface {
  property string iconText: ""
  property string tooltipText: ""
  property color foreground: "#eeeeee"
  property string fontFamily: "monospace"
  signal clicked()
  implicitWidth: 24
  implicitHeight: 24
}
