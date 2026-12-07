// 读取用户选中的文件。CorrWare 的 .cor 用 Windows-1252，不能按 UTF-8 读。
export async function readTextFile(file) {
  if (/\.cor$/i.test(file.name)) {
    const buf = await file.arrayBuffer();
    return new TextDecoder('windows-1252').decode(buf);
  }
  return file.text();
}
