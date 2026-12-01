import QtQuick

// Clean-room geometric SoC icon built from QML primitives so it renders
// crisply at both bar-pill and panel-hero sizes without external assets.
Item {
  id: root

  property real iconSize: 16
  property color color: "#eeeeee"
  property color coreColor: color
  property bool activePulse: false

  implicitWidth: iconSize
  implicitHeight: iconSize
  width: iconSize
  height: iconSize

  readonly property real unit: Math.max(1, iconSize / 16)

  // Top and bottom pins
  Repeater {
    model: 3
    Rectangle {
      x: root.unit * (4 + index * 3.5)
      y: root.unit * 0.5
      width: Math.max(1, root.unit * 1.4)
      height: Math.max(1, root.unit * 2)
      radius: Math.max(0.5, width / 4)
      color: root.color
    }
  }
  Repeater {
    model: 3
    Rectangle {
      x: root.unit * (4 + index * 3.5)
      y: root.height - height - root.unit * 0.5
      width: Math.max(1, root.unit * 1.4)
      height: Math.max(1, root.unit * 2)
      radius: Math.max(0.5, width / 4)
      color: root.color
    }
  }

  // Left and right pins
  Repeater {
    model: 3
    Rectangle {
      x: root.unit * 0.5
      y: root.unit * (4 + index * 3.5)
      width: Math.max(1, root.unit * 2)
      height: Math.max(1, root.unit * 1.4)
      radius: Math.max(0.5, height / 4)
      color: root.color
    }
  }
  Repeater {
    model: 3
    Rectangle {
      x: root.width - width - root.unit * 0.5
      y: root.unit * (4 + index * 3.5)
      width: Math.max(1, root.unit * 2)
      height: Math.max(1, root.unit * 1.4)
      radius: Math.max(0.5, height / 4)
      color: root.color
    }
  }

  // Package die outline
  Rectangle {
    anchors.centerIn: parent
    width: Math.max(6, root.iconSize - root.unit * 5)
    height: width
    radius: Math.max(1, root.unit * 1.8)
    color: "transparent"
    border.width: Math.max(1, Math.round(root.unit * 1.3))
    border.color: root.color

    // Silicon core die
    Rectangle {
      anchors.centerIn: parent
      width: Math.max(2, parent.width * 0.44)
      height: width
      radius: Math.max(1, root.unit * 0.8)
      color: root.coreColor
      opacity: root.activePulse ? 1.0 : 0.85
    }
  }
}
