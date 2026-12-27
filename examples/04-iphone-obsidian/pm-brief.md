# iPhone 录音怎样自动变成 Obsidian 笔记

[阅读完整研究](./full-research.md) · [独立复核记录](./review.md) · 2026 年 12 月 27 日

> [!IMPORTANT]
> - **准备录一条新想法**，先试 Obsidian 自带的语音记录。说完确认保存即可。想回听时，先打开「保存音频文件」。
> - **只有几条旧录音**，从苹果语音备忘录复制听写文本，用快捷指令追加到日记。每条仍要手动选择。
> - **想让每条录音自动生成文件**，能换录音应用就试 v2md 的付费自动导出。要继续用苹果语音备忘录，可用 Mac 定时处理。

## 1. 目前有哪些做法

**先看录音从哪里来。** Obsidian 能把刚说的话写进笔记。已经存在苹果语音备忘录里的文件，则要先复制文本、分享录音，或同步到电脑处理。

| 录音习惯 | 先试哪种方法 | 还要做什么 |
| --- | --- | --- |
| 直接记新想法 | Obsidian 语音记录 | 录完确认保存 |
| 偶尔整理旧录音 | Apple 听写与快捷指令 | 逐条复制文本 |
| 手机自动导出 | v2md | 付费并选好目标目录 |
| 每天用语音备忘录 | voice-memory | 配置 Mac 定时任务 |

## 2. 现成方案能做什么

**只用 iPhone，先花一分钟录一句话。** 在 [Obsidian 快速记录](https://obsidian.md/zh/help/quick-capture)里选保存位置和中文，开始录音。说一句「周五改乘高铁，因为机场离会场太远」，点对勾，再搜「机场」。[查看官方操作画面](https://github.com/obsidianmd/obsidian-help/blob/master/en/Attachments/ios-voice-capture.png)。

**旧录音已有文字，可以少做几步。** 在[语音备忘录](https://support.apple.com/zh-cn/guide/iphone/iph00953a982/ios)复制听写文本。新建快捷指令，先获取剪贴板，再用 [Obsidian 的「速记到日记」](https://obsidian.md/zh/help/ios)追加文字。补录以前的内容时，写清原录音日期。

**想在手机上自动导出文件，先验证目录权限。** 用 [v2md](https://apps.apple.com/cn/app/v2md-%E5%BD%95%E9%9F%B3%E8%BD%AC%E6%96%87%E5%AD%97%E7%AC%94%E8%AE%B0/id6744820344) 免费转写并手动导出一次。确认目标仓库能看到这份 Markdown 后，再决定是否付费开启自动导出。

**保留原有录音习惯，试一次 Mac 本地处理。** [voice-memory](https://github.com/a47968207-hash/voice-memory) 可以读取同步到 Mac 的语音备忘录，按天生成笔记。下图是用 17.7 秒合成普通话实测的结果。程序截取了 6 秒原音，第二次同步后保留了批注。

![Mac 本地转写，按时间回听并保留批注](./assets/voice-memory.gif)

## 3. 仍有什么限制

> [!WARNING]
> **录下文字和保留原音是两个设置。** Obsidian [1.15.1](https://obsidian.md/changelog/2026-11-12-mobile-v1.15.1/) 起默认关闭音频保存。iOS 快速记录要求 iOS 26 或更新版本。想使用锁屏小组件直接录音，建议更新到 [1.16](https://obsidian.md/changelog/2026-12-22-mobile-v1.16.2/) 或更新版本。

**控制录音去向时，分别检查转写和同步。** 在 Mac 本地转写时，iPhone 到 Mac 的传输仍可能使用 iCloud。若不允许云端传输，可用有线方式导出副本，在本地目录中处理。

## 4. 怎样试用和继续追问

**只需要文字时，隔天能搜到原因就够了。** 要回听，再检查保存的音频能否播放。要批量导入，先拿三条非敏感录音测试，在其中一条上补一句自己的想法，再次运行，检查批注和重复文件。

> [!TIP]
> 可以接着问「我已有 200 条中文语音备忘录，怎样只选三条在 Mac 上试用？」或「我只有 iPhone，能否每天把多段录音追加到同一篇日记？」

这次沿用[前一份设备调研](https://github.com/a47968207-hash/voice-memory/blob/main/docs/wearable-recorder-vs-phone-memory-pm-brief.md)提出的回听需求，补查了软件和导入方式。[完整研究](./full-research.md)还比较了 Windows、社区插件和订阅服务。voice-memory 与本调研工具由同一作者维护。
