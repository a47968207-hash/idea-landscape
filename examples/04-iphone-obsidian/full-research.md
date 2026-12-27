# iPhone 录音怎样自动变成 Obsidian 笔记

[阅读速读版](./pm-brief.md) · [独立复核记录](./review.md) · 2026 年 12 月 27 日

> [!IMPORTANT]
> - **新录一条想法**，在 Obsidian 选好中文和保存位置，录完确认。要回听，请提前打开保存音频的选项。
> - **整理已有语音备忘录**，少量可以逐条复制听写文本，一次处理多条可以导出文件，或用 Mac 接收录音。
> - **希望长期自动整理**，先确定是否愿意改变录音习惯。用 v2md 录音可付费自动导出，继续用语音备忘录可配置 Mac 定时处理。

## 一、探索现状综述

**在手机上按哪个录音键，决定了哪些步骤可以省掉。** 在笔记应用内录音，应用能直接写入文字。录音已经保存在苹果语音备忘录时，其他工具还需要取得文本或音频文件。支持导出 Markdown 的应用未必能自动读取苹果录音库。

**这次复用了什么？** [此前的随身录音设备调研](https://github.com/a47968207-hash/voice-memory/blob/main/docs/wearable-recorder-vs-phone-memory-full-research.md)讨论使用手机还是另带一台设备，也提到录音积累后难以找回原话的问题。本次沿用检索和回听的测试方法，重新核对手机端软件、导入条件、费用与数据去向。设备购买建议没有直接用于软件选择。

**实际验证了哪一步？** 在 Apple 芯片 Mac 上用 17.7 秒合成普通话，运行 voice-memory 转写并向临时笔记目录写入 Markdown。按时间截取的原音长 6 秒。再次同步保留了批注。下文其他应用的判断依据是厂商资料、公开代码与版本记录。voice-memory 与本调研工具由同一作者维护。

## 二、主要做法与代表成果

### 2.1 直接在手机上写入新笔记

**只需随手记，先试 Obsidian。** 打开快速记录，选择目标目录或日记，开启中文语音记录。说出一句包含日期和理由的话，点对勾保存。若锁屏小组件无法直接录音，先查系统和应用版本。要使用其他录音应用生成独立文件，先在 v2md 用免费手动导出测试目录。

### 2.2 将已有录音整理到日记

**只需已有听写文本时，可以少做一次转写。** 在语音备忘录中复制文本。创建快捷指令，按顺序加入[获取剪贴板](https://support.apple.com/zh-cn/guide/shortcuts/-apd081d9d61f/ios)和 [Obsidian 的速记到日记](https://obsidian.md/zh/help/ios)，把第一步的结果作为第二步的输入。用一条普通录音检查授权和日期，历史录音应另外注明原始时间。

**想保留音频时，单独导出录音。** 选取文件交给 RecordNote 等插件处理，或把文件存入指定目录交给电脑。语音备忘录没有显示听写文本时也可这样做。

### 2.3 用电脑持续接收录音

**先选好从手机到电脑的传输方式。** 继续用语音备忘录时，可以通过 iCloud 同步到 Mac。使用其他录音应用或 Windows 电脑时，可以导出到电脑可访问的文件夹。只允许本地处理时，先确认是否允许云端传输，必要时手动复制文件。

**分两步查找遗漏。** 传输完成表示文件到了电脑。还应核对转写程序是否处理了文件、Obsidian 是否能搜索到文本。文件正在下载时，先等待写入完成，再检查下一次运行结果。

## 三、与你的需求有什么关系

### 3.1 直接试用与组合采用路径

| 方案 | 从哪里录音 | 所需设备 | 自动完成什么 | 主要限制 |
| --- | --- | --- | --- | --- |
| Obsidian 语音记录 | Obsidian | iPhone | 实时转写，确认后保存 | iOS 26 起，原音需另开 |
| Apple 与快捷指令 | 语音备忘录 | iPhone | 追加已复制的文本 | 每条都要手动选取 |
| v2md | v2md | iPhone | 转写后自动导出文件 | 自动导出收费 |
| RecordNote | 插件或已有文件 | iPhone 等 | 处理选中的录音 | 先检查转写服务与费用 |
| voice-memory | 语音备忘录 | Apple 芯片 Mac | 定时生成每日笔记和会议稿 | 需安装模型、启用同步 |
| ScribeWatch | 指定文件夹 | 电脑 | 发现文件后处理 | 需安排传输并测试中文 |
| MacWhisper | 指定文件夹等 | Mac | 向 Obsidian 发送转写结果 | Pro 和插件 |
| Voicenotes | Voicenotes | 手机与插件 | 定时同步笔记 | 云端服务与付费集成 |

#### 对当前需求的价值判断

**新录音先试系统已有的工具。** 若不再需要手工复制且能找到原话，继续使用即可。若每天仍需逐条搬运，先比较更换录音应用的成本和维护电脑的成本。需要保留原有习惯、批量处理中文、按时间回听时，Mac 本地程序才更值得投入时间。

> [!TIP]
> 已有 200 条中文录音时，先导出三条副本。关闭自动来源，把副本放入 voice-memory 的 `inbox/`，在本地测试目录运行两次。逐一核对文字、数量和日期，编辑其中一条再检查批注。若出现重复笔记或日期错位，先检查文件名、录音时间与来源，再决定是否扩大导入范围。

### 3.2 怎样继续使用原有笔记

**把自己的判断留在容易找到的地方。** 如果要记入同一篇日记，可以在模板中放一个「语音记录」标题，再把文字追加到这个位置。需要多次转写时，把长期保留的评论写入关联笔记，或保留可人工合并的版本。

**回听需求会改变保存方式。** 仅为检索可以只存文本。要长期回听，检查原音保留期限、笔记链接能否跨设备打开、同步空间是否足够。本次测试只核实了 Mac 本机截取原音。

> [!NOTE]
> 继续追问时给出一条会改变选择的条件。例如「我只有 iPhone，也不想订阅，能把多条新录音写到同一篇日记吗？」先试 Obsidian 的日记保存位置。已有录音则试剪贴板快捷指令。

## 四、完整项目与资料来源

### 4.1 Obsidian 语音记录

[快速记录帮助](https://obsidian.md/zh/help/quick-capture)列出 iOS 26 起的系统要求、录音设置和支持语言，包括中文与粤语，实际以设备显示为准。[2026 年 11 月的移动版 1.15](https://obsidian.md/changelog/2026-11-02-mobile-v1.15.0/)加入语音记录。[1.15.1](https://obsidian.md/changelog/2026-11-12-mobile-v1.15.1/)开始默认关闭音频保存。

[2026 年 12 月的 1.16](https://obsidian.md/changelog/2026-12-22-mobile-v1.16.2/)支持小组件直接录音。[iOS 帮助](https://obsidian.md/zh/help/ios)列出语音记录、追加日记等快捷指令。[基础应用免费](https://obsidian.md/pricing)，官方跨设备同步另计。这里的录音入口用于新录音。

### 4.2 Apple 语音备忘录与快捷指令

[Apple 中文文档](https://support.apple.com/zh-cn/guide/iphone/iph00953a982/ios)说明 iPhone 12 及后续机型可以查看和复制听写文本，支持简繁中文，部分国家或地区受限。复制文字不会同时复制音频。要继续在 Mac 使用录音，按[同步说明](https://support.apple.com/zh-cn/guide/voice-memos/vma6cc4d0571/mac)开启 iCloud。此方案不需要额外购买转写应用。

### 4.3 v2md

[中国区 App Store](https://apps.apple.com/cn/app/v2md-%E5%BD%95%E9%9F%B3%E8%BD%AC%E6%96%87%E5%AD%97%E7%AC%94%E8%AE%B0/id6744820344)列出设备端中文转写和免费手动导出。每次转写后自动导出需要高级版或一次购买 Offline Plus。云端转写会传输音频，在线整理等功能会处理相关文本。应先用目标仓库验证实际写入权限。

### 4.4 RecordNote

[社区插件目录](https://community.obsidian.md/plugins/recordnote)与[项目说明](https://github.com/0xcjl/RecordNote)列出移动端录音、导入已有文件、使用已有转写和整理笔记等功能。适合先从手机分享一条录音测试。安装前检查模型服务、凭据、单文件限制和计费。未验证自动读取整个语音备忘录库。

### 4.5 voice-memory

[使用说明](https://github.com/a47968207-hash/voice-memory)和[配置模板](https://github.com/a47968207-hash/voice-memory/blob/main/config/settings.example.json)列出 Apple 芯片 Mac、FFmpeg 和模型要求。项目采用 MIT 许可，本地转写无需订阅。语音备忘录首次默认检查最近 24 小时，后续依据[导入记录](https://github.com/a47968207-hash/voice-memory/blob/main/scripts/sync_voice_memos.py)处理新增内容。历史录音可按日期补充。

**定时运行和写入 Obsidian 需要分别开启。** 同步内容包括每日笔记、会议草稿和索引，分段逐字稿和归档音频留在 Mac。符合条件的本地原音默认 30 天后可被清理。

[本次测试版本](https://github.com/a47968207-hash/voice-memory/commit/071f49b9a8fa7d2ffba9dcf4b75d0d7afb6e7f32)使用合成语音、临时录音目录和测试笔记目录。验证了登记测试声纹、转写、截取原音、保留批注及另存冲突稿。没有测试真实 iCloud 传输和多人识别准确率。

### 4.6 ScribeWatch

[开源项目](https://github.com/GodsQuantum/ScribeWatch)可监视电脑上的文件夹，生成 Markdown 并归档处理过的文件。[安装包](https://github.com/GodsQuantum/ScribeWatch/releases/tag/v0.6.6)覆盖 Windows、macOS 和 Linux。要自行安排把录音放入该目录。根据模型选择检查下载量、中文支持和是否使用外部服务。

### 4.7 MacWhisper

[官方集成说明](https://docs.macwhisper.com/article/53-integrating-macwhisper-with-other-services)要求 Pro 和 Obsidian 的 Local REST API 插件。[文件夹自动转写](https://docs.macwhisper.com/article/35-automatically-transcribing-files-in-watch-folders)适合电脑已能收到录音的用户。试用时另查转写完成后能否在选定目录中自动创建笔记。

### 4.8 Voicenotes

[订阅说明](https://help.voicenotes.com/en/articles/15389129-pricing-and-billing)将 Obsidian 列为 Pro 高级集成。[官方插件](https://help.voicenotes.com/en/articles/13250610-obsidian-plugin)支持配置同步频率、目录和音频下载。默认不下载音频。需要使用云端账户，适合已在该服务录音的用户。

### 4.9 Windows 与 voice-notes-to-obsidian

[项目文档](https://github.com/ForeignTrades/voice-notes-to-obsidian)介绍用快捷指令将录音写入 iCloud 云盘，再由 Windows 处理。[处理程序](https://github.com/ForeignTrades/voice-notes-to-obsidian/blob/main/process_voice_notes.py)默认选择英语模型 `medium.en`，中文应改用多语言模型。默认尝试通过 Claude CLI 整理逐字稿。若希望避免这一步，运行前设置 `VOICE_NOTES_CLEANUP=0`。

### 4.10 其他手机应用

- [Markdown Voice Memos](https://apps.apple.com/kw/app/markdown-voice-memos/id6754059256)可导入录音、选择保存目录，提供支持中文的设备端模型。具体内购范围待确认。
- [Vox.md](https://apps.apple.com/us/app/vox-md-quick-capture-notes/id6758967337)可写入指定目录，使用预设新建或追加内容。先检查试用次数和后续费用。上述两个链接来自不同地区的商店。
- [Whisper Notes](https://whispernotes.app/save-transcripts-to-folder)的 iPhone 自动副本是 TXT。手动可导出 Markdown，Mac 版可在录音旁自动生成 Markdown。

### 4.11 其他 Mac 项目

[apple-to-obsidian](https://github.com/ibrahiem9/apple-to-obsidian)需要 Apple 芯片、macOS 26 和构建工具。当前每条录音仅支持英语、阿拉伯语或乌尔都语中的一种，中文录音可以跳过。

[voice-to-vault](https://github.com/rupertbreheny/voice-to-vault)默认将音频交给云端模型处理，成本由所用服务决定。原音链接指向电脑上的文件，在手机上回听前需要额外检查。

### 4.12 检索范围和更新条件

2026 年 12 月查阅中英文官方帮助、产品版本记录、应用商店、公开代码与[用户实践](https://www.reddit.com/r/ObsidianMD/comments/1ye0hk9/i_turned_apple_watch_voice_memos_into/)。[复核记录](./review.md)说明独立检索对结论的影响。价格、语言与文件权限以使用地区和设备版本为准。

如果未来 Obsidian 支持自动处理已有苹果语音备忘录，或手机应用允许在本地直接读取用户授权的录音库，应先重试手机方案，再决定是否继续维护电脑端程序。
