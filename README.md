# Structura Desktop

本地优先的 JSON / XML 编辑、校验、可视化与转换桌面工具。文档始终在本机处理，不需要联网。

## 桌面端开发

```bash
pnpm install
pnpm desktop:dev
```

## Web 回归测试

使用项目指定的 pnpm 版本安装依赖。Playwright 测试使用生产构建，并在本机的 127.0.0.1:4287 启动临时预览。

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm exec playwright install chromium
pnpm test
```

已安装 Chrome 时，可设置环境变量 `PLAYWRIGHT_CHANNEL=chrome` 使用本机浏览器。修改前端后请重新运行 `pnpm build` 再测试。

## 文档处理约定

- JSON 格式化和压缩保留数字原文、注释和重复键。单行注释后会保留必要的换行。比较页的格式化预览只读。
- 转换为 XML 时，顶层数组使用 `root` 容器，单键数组使用该键作为容器，成员为 `item`。XML 属性使用 `@名称`，文本使用 `#text`，混合内容和交错的同名元素使用 `#content` 有序数组。
- 格式转换无法完整表达所有类型。XML 标量读回为字符串，空数组、空值和空元素的类型信息可能丢失，JSON 注释不会转换。重复键、非法 XML 名称及无法安全转换的 XML 节点会阻止应用转换。
- 树预览最多生成 20,000 个节点、256 层，定位和搜索限于已生成节点。长值在树中只展示前 4,096 个字符，点击仍复制完整值。编辑及导出使用完整文档。
- 历史页可关闭自动快照。最多保留 12 条，单条超过 750,000 字符时只在本次会话保留最近一条大文档快照。请在关闭窗口前导出需要长期保存的文档。

## 构建 macOS 安装包

```bash
pnpm desktop:build
```

安装包会生成到 `src-tauri/target/release/bundle/`。

## 构建 macOS / Windows 安装包

仓库内置 `Build desktop installers` GitHub Actions 工作流。手动运行后会生成：

- macOS 通用版 DMG（兼容 Apple Silicon 和 Intel）
- Windows 11 64 位 NSIS EXE 安装器

在对应工作流运行页面的 Artifacts 区域下载即可。

### 安装包签名说明

当前发布的 macOS 和 Windows 安装包尚未使用正式开发者证书签名或公证，仅适合测试和自行分发。macOS 可能提示“无法验证开发者”，Windows 可能显示 Microsoft Defender SmartScreen 提醒。请只从本仓库的 GitHub Actions 或 Releases 下载，并在安装前核对发布方提供的 SHA-256 校验值。

## 第一版功能

- JSON / XML 自动识别与手动切换，JSON 支持 `//` 和 `/* */` 注释
- Monaco Editor 语法高亮与折叠
- 格式化、压缩、去转义、校验与错误位置提示
- JSONPath / XPath 树形浏览及源码联动
- JSON 与 XML 双向转换
- 双栏 Diff、字符级高亮、同步滚动与精确差异导航
- 并排/单栏、忽略空白、格式化后比较及差异块回退
- 浏览器缩放与窄屏自适应，编辑器、树视图和 Diff 支持统一字号调节
- 系统原生文件打开、保存，支持文件拖拽导入与复制
- 浏览器本地快照历史
- 深色 / 浅色主题

## 仅运行 Web 界面

```bash
pnpm build
pnpm preview
```

## 开源许可

本项目基于 [MIT License](./LICENSE) 开源。
