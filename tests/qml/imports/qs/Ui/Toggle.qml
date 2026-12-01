import QtQuick

BorderSurface {
  property string label: ""
  property string description: ""
  property bool checked: false
  property color foreground: "#eeeeee"
  property color accent: "#77aa88"
  property string fontFamily: "monospace"
  signal clicked()
  implicitWidth: 240
  implicitHeight: 48
}
