# 《明日方舟：终末地》美术资源

> **版权与许可**：立绘是游戏内素材，版权归鹰角网络（Hypergryph）及相关权利人所有。
> 本仓库只是个人提取结果与方法的记录，不对游戏素材授予任何开源许可。
> 公开仓库、转载或再分发前请自行确认授权；更稳妥的做法是保持私有。

需要一台 Windows x64 电脑、游戏本体，以及首次联网。只要按下面的顺序，不依赖当前
会话里留下的临时工具；不需要预先装好 Git、Python 或 Node。EndfieldStudio 的源码
可以直接从 GitHub 下载 ZIP，不需要 Git 也可以取到。

1. **准备 .NET 9 SDK。** 从微软官网下载 .NET SDK **9.0.321** 的 Windows x64 安装程序
   或压缩包并安装/解压。直接用浏览器访问官方下载地址
   https://builds.dotnet.microsoft.com/dotnet/Sdk/9.0.321/dotnet-sdk-9.0.321-win-x64.zip
   即可，也可以从 https://dotnet.microsoft.com/download/dotnet/9.0 进入下载页。
2. **准备EndfieldStudio 源码。** https://github.com/EIHRTeam/EndfieldStudio
3. **编译提取工具。** 用 .NET SDK 自带的 dotnet build，以 Release 配置构建
   AnimeStudio.Endfield.Cli 项目。首次构建会联网从 NuGet 还原依赖；成功后在项目的
   bin/Release/net9.0 目录得到 endfield-dump.dll。这一步不需要 Visual Studio。
4. **准备要读取的路径。** 游戏输入路径必须是游戏目录下的
   Endfield_Data/StreamingAssets，它下面要有 VFS 文件夹。目标目录填一个新的暂存目录。
   查看 metadata/unityfs_paths.csv：每一行给出一个 character_id 和一个 source_bundle
   （如 Data/Bundles/Windows/main/…ab）。以后重新导出时就用这些值限定范围。
5. **调用 endfield-dump 的 extract 子命令。** 把游戏 VFS 路径设为输入目录；把暂存目录设为
   输出目录；块类型只选 Bundle；对象类型只选 Texture2D；输出格式选 png；资源名称用角色 ID
   的命名规则筛选且不能匹配 _s 小图。只解密这些 Bundle。


整个过程只读游戏目录，不改游戏文件，也不需要启动游戏。首次下载好 SDK 和源码之后，
这些内容可以留在本机重复使用；游戏更新前都可以凭本文件和仓库里的元数据重新得到同一套图。

## 发布索引

根目录的 `_anime_archive.manifest.json` 是给 GitHub Pages 聚合站读取的元数据入口；`_anime_archive/character/_index.json` 是角色分片摘要，`_anime_archive/character/<id>.json` 是逐条详情，共 37 条角色记录。

角色分片由仓库内已有的数据生成，不依赖仓库外的临时文件：

- 主图（2048×2048 立绘）：`assets/beyond/dynamicassets/gameplay/ui/sprites/characterportrait/*.png`
- 头像小图：`assets/beyond/dynamicassets/gameplay/ui/sprites/` 下 6 个头像目录，每个角色各 6 张
- 角色名称：`table/CharacterTable.json` + `table/I18nTextTable_*.json`（全部 14 个语言表）
- 未进入主角色表的 `chr_0039_mimino`（米米诺）：`table/ForesightCharGrowthTable.json`

条目详情的 `asset` 是数组，首项固定为 `image` 资源：

```json
"asset": [
  {
    "type": "image",
    "uri": "assets/.../characterportrait/chr_0004_pelica.png",
    "thumbnail_uri": "assets/.../charicon/icon_chr_0004_pelica.png"
  }
]
```

缩略图使用 `charicon`（152×212）这一套头像，字段名为 `asset[0].thumbnail_uri`。其余五套
小图仍保留在仓库的原始资源目录中，但当前不写入角色分片。

角色的 `name_i18n` 会读取 `table/I18nTextTable_*.json` 的全部语言表，当前有 14 个表就填
14 个语言：`BR、CN、DE、EN、FR、ID、IT、JP、KR、MX、RU、TC、TH、VN`，输出时转换成对应的
BCP 47 语言标签。以后新增 `I18nTextTable_<后缀>.json` 会被脚本自动发现。

生成脚本为 `_anime_archive.build.mjs`，需要 Node.js（已在 Node.js 26 上验证）。修改角色表
或增删立绘后，在仓库根目录运行：

```powershell
node _anime_archive.build.mjs
node _anime_archive.build.mjs --check
```

第一条命令更新元数据、角色分片与逐条详情；`--check` 只校验文件是否最新，不写入，可用于 CI。
生成结果遵循 Anime Archive Manifest v1：根元数据只含 `game_name_i18n`、`locales`、`base_uri`、`shards`；
分片带有 `category`、`category_name_i18n`、`items`，条目摘要带 `thumbnail_uri` 与 `attributes`；
逐条详情带 `id`、`links`、`name_i18n`、`asset`、`attributes`。分片与条目固定从 `_anime_archive/` 下按约定路径加载。
根目录的 `.nojekyll` 让 GitHub Pages 原样发布这些静态文件。
