# 独立复核改变了哪些建议

[速读版](./pm-brief.md) · [完整研究](./full-research.md) · 2026 年 12 月 27 日

**最省事的选择没有变化。** 在手机上新录一条想法，优先试 Obsidian 自带功能。复核补充了旧录音的快捷指令和手机自动导出方案，并修正了几个默认设置。

| 初稿 | 复核后采用的说法 | 为什么影响选择 |
| --- | --- | --- |
| 录音后检查原音 | 想回听时提前打开音频保存 | [1.15.1 更新记录](https://obsidian.md/changelog/2026-11-12-mobile-v1.15.1/)明确默认关闭 |
| 旧录音逐条复制粘贴 | 可将剪贴板内容直接追加到日记 | [Obsidian 快捷指令](https://obsidian.md/zh/help/ios)省去打开日记的步骤 |
| 自动整理主要依靠电脑 | 新录音可用 v2md 付费自动导出 | [应用商店](https://apps.apple.com/cn/app/v2md-%E5%BD%95%E9%9F%B3%E8%BD%AC%E6%96%87%E5%AD%97%E7%AC%94%E8%AE%B0/id6744820344)区分免费手动导出与自动导出 |
| Windows 方案的文字整理需要额外开启 | 默认会尝试调用 Claude CLI，可手动关闭 | [处理脚本](https://github.com/ForeignTrades/voice-notes-to-obsidian/blob/main/process_voice_notes.py)中开关默认值为 1 |
| 每次只处理最近一天 | 24 小时是首次导入的默认回看范围 | [导入程序](https://github.com/a47968207-hash/voice-memory/blob/main/scripts/sync_voice_memos.py)单独记录处理过的录音 |
| 每个用户都测试回听与同步 | 只需要文字时先验证能否检索 | 回听和同步仅适用于需要这些功能的人 |

## 我们怎样复核

主笔使用 Codex 整理第一版，参考了[随身录音设备的旧调研](https://github.com/a47968207-hash/voice-memory/blob/main/docs/wearable-recorder-vs-phone-memory-full-research.md)。使用 idea-landscape 1.6.0 的两步复核程序，独立模型为 `gpt-6.3-astra`，推理强度为 `max`。

第一步只提供问题和用户明确的限制，独立联网检索约 6 分 40 秒。第二步核对初稿和公开仓库资料约 9 分 55 秒。两步合计约 16 分 35 秒，不包括主笔调研、实际运行和修订时间。

**复核也有局限。** 较多桌面软件会增加手机用户的选择负担。速读版只保留四种常见做法，其他候选放入完整研究。部分建议针对修复前的 voice-memory 版本。我们用修复后的代码重新测试了批注保留，分别说明了 Mac 实测和厂商文档能确认的范围。

**仍待验证。** 本次没有在实体 iPhone 上逐一安装第三方应用，也没有实测跨设备同步延迟、不同口音的识别率、订阅购买或企业设备上的目录权限。
