# 在 9Pets 试听语音、阅读剧情和回放战斗

打开 [9Pets](https://9pets.tab.homes/)，在角色页点一条语音，或在剧情页点「开始演出」。网页按需载入录音和画面，无需预先下载或导入 ZIP。配音默认跟随页面语言。英文录音缺失且有中文录音时，可以在角色页、剧情对白、过场和技能预览里切换中文。手动选择会保存在当前浏览器，界面和字幕设置保持不变。点「音频设置 → 配音语言 → 跟随页面」可恢复自动切换。

## 英文阅读和高清音质

剧情字幕默认跟随页面语言。要听英文配音并看中文字幕，可在剧情窗口上方选择 English，下方选择「字幕 · 中文」。配音和字幕分别设置，有英文录音的台词也可能暂缺英文文本。

英文字幕沿用剧本自带英文，并从玩家整理的 [国际服剧情档案](https://github.com/VioletWilde/Reverse1999-Story-Compendium/tree/4bbf91c96c8c9ffac6dac30d1bc4e0b6e9313d27) 补入可核对的台词。标有「Global EN · game data」的台词已核对剧本编号、步骤、原句、说话人和语音事件。标有「Global EN · Story Compendium」的台词由中英对照本匹配，点击标识可查看来源。没有可靠匹配时显示中文原文，标注「English text unavailable」。衣着说明、简介和生日故事单独整理，可能使用非官方译文。

在[《缺席》](https://9pets.tab.homes/stories.html?story=306612)点「播放原声」，可以看到标题和地点牌，再进入第一句对白。「跳过转场」可直接进入该句。默认 1× 使用剧本中的分步时长和声音延迟。对白会等录音播完，并保留阅读时间。缺少的录音不会用合成语音替代。

网页默认使用[高清分段音轨](https://github.com/TabNahida/9Pets/releases/tag/assets-sound-v1)，按时间定位到对应片段。显示 HQ 时正在用高清音轨。网络慢时，有轻量版的录音会自动回退。可在「音频设置」取消「高清音质」，下一次播放生效。部分环境音只有高清版本。

## 直接观看

- [全角色技能演出](https://9pets.tab.homes/battle.html?mode=skills)中点「选角色」，输入角色名、编号或衣着。点击衣着后可分别播放两个技能与终结技。勾选「仅有过场视频」可筛选带影片的衣着。首次进入若浏览器阻止声音，点「从头有声播放」。
- [37 · 泉眼深处](https://9pets.tab.homes/battle.html?mode=skills&hero=3066&skin=306604&skill=ult)和 [3155 的短版](https://9pets.tab.homes/battle.html?mode=skills&hero=3155&skin=315501&skill=ult&cut=short)可直接观看带配音的终结技。短版可单独播放，正常战斗使用完整版本。
- [序章](https://9pets.tab.homes/stories.html?story=100001)从过场开始，播放完毕后自动进入对白，也可以直接切至对白。开启自动播放后会等该句录音结束再翻页。分支需要点选，试试[第一章的选项](https://9pets.tab.homes/stories.html?story=100101)。
- [爱丝琳](https://9pets.tab.homes/character.html?id=3161)、[诺格青枝](https://9pets.tab.homes/character.html?id=3162)和[波泽蒂](https://9pets.tab.homes/character.html?id=3167)均可查看衣着、播放语音和打开网页桌宠。

## 高清下载与本机预览（可选）

Windows 下双击项目根目录的 [Start-9Pets.cmd](Start-9Pets.cmd) 即可打开 [9Pets 首页](http://127.0.0.1:8787/)。保留启动窗口，结束使用时按 Ctrl+C。重复双击会复用同一地址。也可以在终端执行 `python -m pipeline serve --open`。需要安装 Python，WebGL 预览依赖项目原有的运行库和模型，首次构建见 [README](README.md)。

已有本机构建时，预览服务直接使用 `dist/reslib/` 和 `assets/audio-extracted/`。全新检出项目后，可双击 [Install-9Pets-Media.cmd](Install-9Pets-Media.cmd)，或执行 `python tools/install_media.py`。脚本从 [GitHub Release](https://github.com/TabNahida/9Pets/releases/tag/assets-media-v2) 获取约 2.14 GB 的 ZIP，按 [SHA-256 清单](docs/registry/v1/media/packs.json) 校验，再安装到 `docs/`，请为缓存和解包预留约 5 GB。已下载的分包存放在 `release-assets/assets-media-v2/`，再次运行会复用。仅安装战斗可执行 `python tools/install_media.py --groups core battle effects scenery icons video cast`。模型仍沿用原有的本地构建和在线来源。

如需在网页上使用高清包，可从「音频设置 → 高清与离线下载」选择下载好的 ZIP。可一次选择多份，不需要解压。保存后刷新页面，素材仅保存在当前站点的浏览器中。各组文件按编号分卷，同组全部加载后覆盖最完整。

| 资源组 | 内容 |
| --- | --- |
| core | 录音和音效的事件索引 |
| battle、effects、scenery、icons、video | 技能声音、贴图、时间轴、镜头与 24 段影片 |
| cast | 角色档案录音、触碰、受击和结算等语音 |
| bonus | 商店、活动、关卡和角色剧情补充录音 |
| story、lines、story-video | 剧本与背景、逐句配音、序章过场 |
| profile、site | 4.2 头像、爱丝琳剧情立绘和开源备用字体 |

## 角色、剧情与战斗

- [37 的角色页](https://9pets.tab.homes/character.html?id=3066&skin=306601&mode=live2d) 显示当前配音语言和衣着下可播放的录音数量。可播放的语音列表默认展开，录音可暂停、拖动进度和停止。切换衣着自动停播。英文可试听 37 的 27 句商店录音。点击模型仅在已匹配触碰录音时发声。灰机 Wiki 链接在新标签页打开。
- 在[红弩箭的角色页](https://9pets.tab.homes/character.html?id=3004)展开「剧情语音」可按场景播放本人台词。切换场景时按需载入原剧本，页面缺少对应语言的字幕时保留已有文字。
- [生日故事](https://9pets.tab.homes/stories.html) 收录已有角色表中的 143 位角色、634 段文字。另有 [19 篇主线导读](https://9pets.tab.homes/stories.html?chapter=1) 与来源。支持自动翻页、回看记录和续读。对白有对应录音时可调速、暂停和重播，未匹配录音时只显示文字。
- [编队页](https://9pets.tab.homes/simulator.html) 可以配置角色和对手。进入战斗后选牌，点「开始行动」。排满后仍能撤销，在设置里可改为自动执行。点「查看回放」可复看本局或单步播放。尚无本局记录时显示自动演示。入场、技能和结算只播放已有录音。
- 中文标题、剧情和功能文字默认优先使用华文中宋，小字优先使用思源黑体，西文优先使用 Didot。缺少对应字体时自动使用备用字体。详见[字体与许可](docs/assets/fonts/README.md)。

## 不写配置也能导入

1. 角色页展开语音编号，在对应行点「添加」，任选对应录音即可绑定到当前衣着和配音语言，无须改名。
2. 有一批按编号命名的录音时，在「音频设置」选「音频目录」。文件名里的语言标记优先，其次使用名为 `zh`、`en`、`ja`、`ko` 的上级文件夹，最后使用配音语言。无编号的文件会跳过。目录选择功能取决于浏览器支持。
3. 在剧情档案中选择尚未导入的条目，直接粘贴自己的对白，或导入 TXT、SRT、WebVTT、单段 JSON，点击「保存并阅读」。每行按「说话人：内容」填写，省略人名视为旁白。可在行首或行尾用方括号填写音频编号。唯一匹配的角色名会自动加载模型。字幕按文字顺序阅读，不保留影片时间轴。阅读时用左右方向键切换句子，点「编辑对白」可修改刚才保存的原文。

支持单段 `lines`、`rows` 以及常见的 `name`、`text`、`audio`、`head_icon` 字段。自行导入的线性文本按行阅读。资源包剧本另支持原有分支。灰机 Wiki 的外链按章节名或分段编号定位，页面是否存在和声音能否播放取决于其收录情况及访问条件。

## 导入本地文件

角色、剧情、战前准备和战斗设置使用同一个「音频设置」窗口。文件保存在当前浏览器同一站点的 IndexedDB 中，不会上传。换浏览器、域名或端口会切换存储空间。禁用 IndexedDB 时仅当前页面可用，请保留原文件。

仅导入语音时，按角色页面标出的编号命名即可。例如，配音语言选中文，在 37 的初始衣着下导入以下任一文件。

| 文件名 | 使用时机 |
| --- | --- |
| `1306603.zh.wav` | 点击模型或点播 |
| `1306604.zh.ogg` | 开启闲置语音后等待 60 秒 |
| `1306619.zh.mp3` | 选择编队角色 |
| `1306620.zh.wav` | 队首进入战斗 |
| `1306621.zh.wav` | 一、二阶咒语 |
| `1306623.zh.wav` | 三阶咒语 |
| `1306624.zh.wav` | 至终的仪式 |
| `1306630.zh.wav` | 受击 |
| `1306632.zh.wav` | 战斗结算 |

语言标记支持 `zh`、`en`、`ja`、`ko`，省略标记时使用当前配音语言。播放要求浏览器支持音频编码。入场语音和背景音乐可能需要先点击页面。缺少对应语言的配音时保持静音。

背景音乐按 `bgm-preparation`、`bgm-battle`、`bgm-result`、`bgm-story` 命名。短音效按 `sfx-card`、`sfx-merge`、`sfx-hit`、`sfx-crit`、`sfx-ult`、`sfx-heal` 命名。都需加扩展名，例如 `bgm-battle.ogg`。战斗中导入的音效优先，内置合成音效有独立开关。

## 对白、动作和剧情

将自己的试音文件命名为 `recording.wav`，与 [media-example.json](docs/media-example.json) 一起选中导入，配音选中文。在 [《乘法轴上的一天》](https://9pets.tab.homes/stories.html?hero=3066) 打开条目 191701 可查看两句示例。示例会更新这个条目与编号 1306601 的中文录音。若已有自己的内容，请先修改示例编号。

- `clips` 中每条录音需要 `audio` 和本次选择的 `file` 文件名。可附 `lang`、`skinId`、`subtitle`。同编号、语言、衣着的后续导入会更新旧记录。优先匹配专属衣着，再查通用录音。
- `motion`、`face`、`mouth` 可分别给出身体、表情和嘴型轨道。每段使用 `at`、`name` 和可选的 `end`，单位为秒。动作名须为当前模型支持的名称。没有专用嘴型时，支持的 Live2D 模型会根据音频响度开合嘴部。Spine 立绘可显示和播放语音，未实现相同的口型驱动。
- 自定义编号需要加入角色档案时，加 `heroId` 和 `type`。类型 1 至 8 依次为编队、入场、低阶、三阶、终结技、受击、结算、退场。12 和 13 对应触碰，16、20、21 对应闲置，18 对应额外技能。
- `stories` 的每条记录填写 `entry`（整个目录条目）或 `storyId`（单段剧情），二选一。两者可能同号。完整条目优先，其次按目录顺序拼接各段。可从空条目直接下载对应 JSON 模板。
- `lines` 按阅读顺序排列。可填 `speaker`、`text`、`audio`、`heroId`、`skinId`、`image` 和 `delay`。图片用随清单一起选中的 PNG、JPEG 或 WebP 文件名，延迟以秒计。纯文字也可自动阅读。字幕和对白可填单个字符串或以语言代码为键的对象。
- `music` 和 `effects` 可以使用自定义文件名，例如 `"music": {"battle": "concert.ogg"}`。引用的文件须与清单一起选择。导入前先校验整批记录，文件名不能重复。

## 战斗演出与回放

从配队页点[观看演出精选](https://9pets.tab.homes/battle.html?mode=showcase)，可以连续看七段自动战斗动作。精选使用固定编队，不会覆盖已保存的配队。点「下个终结技」可以依次看未锈铠、6 和 37。点「暂停」可停在当前画面，继续播放会从这里接上。「单步」一次播放一整次行动。

技能预览列出 140 位角色和 430 套有独立战斗骨架的衣着，每套提供两个技能和一个终结技。预览中仅所选角色出场。「残留影像」使用 APPLe 的骨架与技能，在图鉴保留资料。三套重复战斗骨架的衣着也仅在图鉴展示。动作、镜头、音效与多段伤害优先按原包时间轴播放，缺少轨道时采用模型动作和舞台效果。Unity 着色器、网格与部分镜头在浏览器里近似呈现。蓄力和释放在预览中合并为一个动作。系统开启「减少动态效果」时，镜头保持固定，技能使用柔光提示。

## 战斗时间配置

在战斗设置中单独载入 JSON，以技能 ID 或时间轴名称为键。下面是示意值，单位为毫秒。

```json
{
  "30660121": {
    "durationMs": 1600,
    "voiceMs": 80,
    "launchMs": 480,
    "impactMs": 730,
    "recoverMs": 1400
  }
}
```

可选 `animation` 指定现有 Spine 动作。配置文件上限 256 KB。手动填写的时间优先于内置时间，配置与回放只保留在当前页面。战斗是独立模拟，部分角色特殊效果、条件倍率和敌方决策为近似处理。

## 索引范围

[语音索引](docs/registry/v1/media/voices.json) 和 [剧情索引](docs/registry/v1/media/stories.json) 使用[公开数据快照](https://github.com/St-Pavlov-Foundation/re1999-data/tree/4ebd80c77aa9a039c66af13dfede16aba3404620/data/json/)的编号、分类和短标题。7,966 条角色语音记录中有 7,796 条能匹配本机音库，包括两条共用的笛音。网页剔除测试样例后有 2,344 份剧本、152,818 句对白及 79 组选项。73,908 句带语音事件，中文录音覆盖 41,409 句，英文覆盖 11,627 句。两个数字有重叠，不能相加。没有对应录音时仅显示字幕，部分 NPC 没有可显示的模型。

角色档案新增 162 条英文、2,236 条中文补充录音。剧情入口复用已有的 3,020 句英文和 16,998 句中文录音，按说话人和音频事件去重。当前副本缺少清单里的 2,281 个英文音库和 127 个英文独立流。其它语言的录音不会顶替英文配音。

使用[本机音库提取流程](assets/README.md)准备文件后，可依次运行 `tools/build_sound_events.py`、`tools/build_battle_effects.py`、`tools/build_battle_camera.py`、`tools/build_battle_video.py`、`tools/build_story_reels.py`、`tools/build_story_backgrounds.py`、`tools/build_story_video.py`、`tools/build_profile_images.py`、`tools/build_bonus_voices.py` 和 `tools/build_role_dialogue.py`。已有早期特效图集时，`python tools/build_battle_effects.py --placement` 可生成场景修正文件。视频转换需要 FFmpeg 和 VP9。剧情视频默认只包含序章，可用 `python tools/build_story_video.py --scope main` 或 `--scope all` 扩大本机范围。用 `python tools/package_reslib.py` 生成分包，发布前核对并将生成的 `media.json` 同步为 `docs/registry/v1/media/packs.json`。

## 维护生日故事索引

使用项目已有的本地角色表运行 `python tools/build_birthday_index.py` 即可更新文字索引。

## 更新在线素材

1. 使用本机已生成的高清分包，核对 `docs/registry/v1/media/packs.json`。新增场景和剧情模型分别由 `tools/build_battle_scenery.py` 与 `tools/build_story_portraits.py` 生成。
2. 运行 `python tools/build_stream_packs.py`，需要 Python 3.11 以上、PyAV、NumPy、Pillow 和带 VP9 编码器的 FFmpeg。浏览器版压缩声音、贴图与影片，保留时间轴、音频编号和模型文件。
3. 运行 `python tools/prepare_pages.py --inventory` 对照高清分包校验文件并生成 `pipeline/stream-packs.json`。将对应的网页分包发布到 `assets-stream-v1`，高清分包与 `media.json` 发布到 `assets-media-v2`。Git 仅保存代码与清单。
4. 将清单提交到 main。Pages 工作流校验 SHA-256 和站点体积，解包到部署目录，再发布到现有域名。安装项目的 Playwright 依赖后，可在 PowerShell 中设置 `$env:NINEPETS_TEST_URL="https://9pets.tab.homes"`，运行 `node tools/smoke_reslib.mjs` 和 `node tools/smoke_voice_language.mjs` 验证线上点播与语言切换。

## 4.2 模型和剧情资源

在项目根目录使用同一份 Android reslib。先执行 `python tools/build_cubism42.py <reslib>`，再执行 `python tools/register_cubism42.py <reslib>`。衣着名称表来自 [skin.json](https://github.com/St-Pavlov-Foundation/re1999-data/blob/main/data/json/skin.json)。下载包通过通用 Live2D 和 Spine 导出器生成，分别放在对应的 Release 下。

准备好分卷语音后，使用 `python tools/package_stream42.py <点播包目录> <reslib>` 生成含新衣着和补充背景的发布清单。若已有点播包，仅补充剧情背景时可执行 `python tools/package_story_delta.py <reslib> <点播包目录>`。发布时按 `pipeline/stream-packs-v42.json` 校验。
