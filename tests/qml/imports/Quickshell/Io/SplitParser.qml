import QtQml

QtObject {
  signal read(string data)
  function feedLine(line) { read(String(line || "")) }
}
