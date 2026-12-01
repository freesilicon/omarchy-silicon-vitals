import QtQuick

BorderSurface {
  property string text: ""
  property string iconText: ""
  property bool selected: false
  property bool bordered: false
  property color foreground: "#eeeeee"
  property color background: "transparent"
  property color accent: "#77aa88"
  property string fontFamily: "monospace"
  property real fontSize: 12
  property real horizontalPadding: 8
  property real verticalPadding: 4
  signal clicked()
  implicitWidth: 80
  implicitHeight: 28
}
