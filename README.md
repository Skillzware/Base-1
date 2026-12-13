<p align="center">
  <img src="docs/logo.png" width="240" alt="Base-1 logo">
</p>

<h1 align="center">Base-1</h1>

<p align="center">
  <strong>Your personal AI agent, right on your desktop.</strong>
  <br>
  A little Jarvis-style companion that can talk with you, remember what matters, understand your screen, and help get things done.
</p>

<p align="center">
  <a href="https://github.com/Skillzware/Base-1-releases/releases/latest"><img src="https://img.shields.io/github/v/release/Skillzware/Base-1-releases?style=for-the-badge&label=Download&color=4F8CFF" alt="Base-1 release"></a>
  <a href="https://github.com/Skillzware/Base-1/stargazers"><img src="https://img.shields.io/github/stars/Skillzware/Base-1?style=for-the-badge&label=Stars&color=yellow" alt="Star Base-1 on GitHub"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL%203.0-4F8CFF?style=for-the-badge" alt="AGPL 3.0 license"></a>
</p>

Base-1 is a desktop AI companion built to feel less like opening another chatbot and more like having your own assistant beside you. It lives on your computer, ready when you need it. Talk to it naturally, ask it to remember something, show it what's on your screen, or give it a task to work through.

It is more than a chat window. Base-1 is an **agent**: it can understand context, use tools, interact with your computer, and turn information into useful visual output.

## What Base-1 can do

- **Talk with you.** Speak naturally or type. Base-1 can respond out loud, so conversations feel more like talking to an assistant than messaging a bot.
- **Remember things.** Keep useful details and context in memory, and help you keep track of things you need to do.
- **Understand your screen.** Base-1 can look at what's on your display, understand what you're working with, and answer questions about it.
- **Use your computer.** Ask it to help with tasks involving apps, websites, and files. It can interact with supported interfaces by clicking and typing.
- **Create visual explanations.** Base-1 can draw information out instead of only giving you paragraphs: graphs, charts, tables, diagrams, images, timelines, and other visualizations.
- **Take action with tools.** It can do more than suggest what you should do. It can use available tools to work through tasks on your behalf.

## Your assistant, right where you work

Base-1 stays close on your desktop, so you can bring it into whatever you're doing without constantly switching tabs or losing your train of thought. Ask a quick question, get help understanding something on screen, request a visual explanation, or hand it a task.

The goal is simple: **one personal assistant that can listen, remember, see, explain, and act.**

## Download

Every build for every OS lives in **[Base-1-releases](https://github.com/Skillzware/Base-1-releases/releases/latest)** — installers and packages, all in one place.

| Platform | Download |
| --- | --- |
| **Windows 64-bit** (most PCs) | [Base-1-releases](https://github.com/Skillzware/Base-1-releases/releases/latest) → `Base-1_<version>_x64-setup.exe` |
| **Windows 32-bit** (older PCs) | [Base-1-releases](https://github.com/Skillzware/Base-1-releases/releases/latest) → `Base-1_<version>_x86-setup.exe` |
| **macOS** | [Base-1-releases](https://github.com/Skillzware/Base-1-releases/releases/latest) → `Base-1_<version>_macos.dmg` |
| **Linux** | [Base-1-releases](https://github.com/Skillzware/Base-1-releases/releases/latest) → `.AppImage`, `.deb` or `.rpm` |

The Windows installers are per-user (no admin needed); the first launch shows a SmartScreen warning — click **More info**, then **Run anyway**. On Linux, the AppImage runs as-is (and updates itself); `.deb` and `.rpm` install through your package manager.

## Privacy

Base-1 does not include analytics, and the developer does not collect usage data. Your messages and any screen content you ask Base-1 to inspect are sent to the AI provider you use. See [PRIVACY.md](PRIVACY.md) for details.

## Contributing

Bug reports, ideas, and pull requests are welcome. [Open an issue](https://github.com/Skillzware/Base-1/issues) to get started. Before submitting a pull request, read [CONTRIBUTING.md](CONTRIBUTING.md). For security problems, follow [SECURITY.md](SECURITY.md).

## License

Base-1 is licensed under [AGPL-3.0](LICENSE). If you distribute modified versions or offer them as a network service, the license requires you to make the corresponding source available under the same license.

## Credits

- **UI font:** [Jupiter](https://fonts2u.com/jupiter-normal.font) (Jupiter Normal), distributed by [Fonts2u](https://fonts2u.com) under the **GNU GPL**.
- **Other fonts:** [Doto](https://github.com/oliverlalan/Doto), [Martian Mono](https://github.com/evilmartians/mono) (code blocks), and [Readex Pro](https://github.com/ThomasJockin/readexpro) (Arabic), all under the [SIL Open Font License 1.1](https://openfontlicense.org).
- **Speech model:** [NVIDIA Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for full third-party dependency licenses.
