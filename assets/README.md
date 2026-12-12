# 9Pets 本地素材

双击 [录音档案](audio-extracted/试听.html) 即可试听。页面离线运行，移动时请保留整个 `audio-extracted` 目录。角色名来自本地角色表，分类来自音库名。文件名中的数字是 Wwise 媒体编号，不能直接当作台词编号。

## 提取结果

| 目录或清单 | 用途 |
| --- | --- |
| [中文](audio-extracted/zh/) · [英文](audio-extracted/en/) | 按语言、音库原名和媒体编号存放 |
| [独立流](audio-extracted/Media/) | 单独的 WEM 音频，保留其下的语言目录 |
| [通用音库](audio-extracted/) | 共用音效、音乐等，沿用原音库名 |
| [曲目索引](audio-extracted/index.csv) | 来源、媒体编号、时长、采样率、文件位置、原包内偏移和字节数 |
| [源文件核对](audio-extracted/sources.csv) | 记录每个原包的 MD5 和内嵌媒体数量。只有事件定义的包可能为零 |
| [不完整片段](audio-extracted/incomplete.csv) | 只有开头的预加载片段。保留原包偏移便于下次配对 |
| [清单缺项](audio-extracted/manifest-missing.txt) | 本次副本里没有的音库和独立音频。清单可包含未下载的语言包和客户端基础资源 |
| [提取统计](audio-extracted/summary.json) | 以文件为单位统计，跨语言或跨库重用的录音可能重复 |
| [Unity 包检查](bundles-audio/inventory.jsonl) | 记录每个 UnityFS 包的对象类型、候选标记、音频路径引用和解析异常。字节命中不代表可播放 |

`ok` 表示完整转封装并通过解码核对。`linked` 表示另一个独立流已完整包含该预加载片段，索引直接指向该文件。`partial` 表示需要同编号的完整流。试听页只列出完整音频。

## 原始资源

保留 `reslib` 相对路径，以便与 `localhash` 对照。原始音库在 `audios/Android`，Unity 资源在 `bundles`。配置、脚本、公告和视频分别留在 `configs`、`luabytes`、`notice`、`videos`。根目录的标记文件保持原位。项目的 `source-cache` 和 `rendered-frames` 独立存放。

## 本地更新

从项目根目录执行。首次构建需要 Python 的 py7zr、soundfile、numpy，Rust 1.84 或以上及本地链接器。解码器使用 [1999decrypt 的音频工具包](https://github.com/66hh/1999decrypt) 中的码本，配合 [audscan 的 Vorbis 模块](https://github.com/xRopers/audscan/tree/master/crates/audscan-core/src/convert) 重建 Ogg。只读解析 BNK 目录表和 WEM 数据，不运行第三方批处理或可执行文件。

```powershell
python -X utf8 tools/prepare_wem.py
python -X utf8 tools/extract_wwise.py
python -X utf8 tools/build_audio_catalog.py
```

原始安装包补全后，可以重复执行后两条。若想保留旧结果，可以给后两条命令传入相同的 `--out` 新目录。用 `--filter` 对单个音库试跑时，请指定独立输出目录，避免替换全量索引。

可选的 Unity 检查使用 `python -X utf8 tools/extract_bundle_audio.py`，需要 UnityPy 1.25.2。当前包带有不同长度的前缀。工具先识别 UnityFS，再对旧格式尝试仓库的异或处理。
