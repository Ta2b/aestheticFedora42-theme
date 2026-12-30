# aestheticFedora42-theme

A night desktop for GNOME Shell 50: a screen frame, a notch that holds the launcher, floating islands, a bubble taskbar and 48 live wallpapers with parallax. Three styles: Ink, Bands and Sky. Everything goes into your home folder, no admin rights needed.

![Sky style, with the controls panel](screenshots/sky.webp)

| Ink, launcher | Bands, dashboard |
|---|---|
| ![Ink](screenshots/ink.webp) | ![Bands](screenshots/bands.webp) |

## Install

You need GNOME 50 on Wayland, an x86_64 PC, a Vulkan driver and about 40 MB in your home folder.

```sh
git clone https://github.com/Ta2b/aestheticFedora42-theme.git
cd aestheticFedora42-theme
./install.sh
```

Then log out and back in: GNOME only picks up a new extension, or a new version of it, at that point. To update, run `git pull`, then `./install.sh` again.

The theme pauses the extensions that fill the same spot (Dash to Dock, Dash to Panel, Ubuntu Dock, ArcMenu, Open Bar, Top Bar Organizer, Rezmon) and gives them back when you stop it.

The wallpaper program is provided ready to run for systems with glibc 2.43 or newer, such as Fedora 44. Elsewhere, `install.sh` compiles it, which requires [Rust](https://rustup.rs).

## Use

```sh
aesthetic add ~/Pictures/beach.jpg sky   # add your own wallpaper to a style: ink, bands or sky
aesthetic forget beach                   # remove it
aesthetic stop                           # go back to your usual GNOME and its extensions
aesthetic start                          # bring the theme back
aesthetic remove                         # remove everything, including the wallpapers you added
aesthetic status
aesthetic terminal on                    # dress the Ghostty terminal too, see below
```

### Terminal

If [Ghostty](https://ghostty.org) 1.2 or newer is installed, it can dress like the desktop: colors, font, outline, title bar and prompt all follow the style, including in the windows already open.

![The terminal in the three styles](screenshots/terminal.webp)

```sh
aesthetic terminal on
aesthetic terminal off   # Ghostty as it was before
```

This adds one line to Ghostty's configuration, and your own settings there keep the last word. Ghostty also takes the icon of GNOME's terminal.

Each style has its own prompt: a caption box cut at an angle for Ink, a striped label for Bands, round pills and a star for Sky. It needs [Starship](https://starship.rs) to be active in your shell, and your own Starship configuration is not touched. To color what you type as well, with [ble.sh](https://github.com/akinomyoga/ble.sh), fzf, eza and bat, add this line at the end of `~/.bashrc` (before `ble-attach` if you have it). The prompt then follows the style in other terminals too:

```sh
[[ ! -r ~/.config/aesthetic/terminal/colors.bash ]] || source ~/.config/aesthetic/terminal/colors.bash
```

### Shortcuts

| Shortcut | What it does |
|---|---|
| Super, or Alt+Space | launcher: apps, files, calculations, actions |
| Super+C, Super+S | controls: sound, power mode, style, wallpaper, log out and power off |
| Super+N, Super+V | notifications |
| Super+Shift+D | dashboard |
| Super+Shift+F | next wallpaper |
| Super+Shift+T | next style |
| Super+Shift+B | taskbar at the bottom, on the left, on the right |
| Super+D, or the end of the taskbar | go to the desktop by minimizing every window, then bring them back |
| Super+W | GNOME overview |
| Super+1 to 9 | taskbar app |

Super+Shift+S is left free. To take screenshots with it, like on Windows:

```sh
gsettings set org.gnome.shell.keybindings show-screenshot-ui "['Print', '<Super><Shift>s']"
```

The interface is in French when your session is, and in English otherwise.

Apps that keep running after their window is closed, such as Discord or Steam, get an icon next to the indicators: left click brings them back, right click opens their own menu, with the line that quits them. Flatpak apps running without a window show up there too, even when they offer no icon.

Indicators from other extensions fold behind an arrow. The buttons of the extensions listed under `hidden` in `~/.config/aesthetic/settings.json` are never shown; the extensions themselves keep working. On 42 school computers, the school indicators always stay visible, in a shorter form.

## How it works

- `extension/`: the interface, made of native GNOME actors. No code runs on every frame: motion is left to Clutter, and information comes in through signals.
- `engine/`: a Rust program (wgpu, Vulkan) that draws the wallpapers in its own window, below all the others. It uses the NVIDIA card when there is one, at 60 frames per second, and otherwise the display's GPU at 30. It stops drawing as soon as a maximized window covers the screen. It also provides the system readings and the file search.
- `assets/`: the 48 wallpapers, cut into layers, and `wallpapers.json`, which describes how each layer moves.
- `tools/`: scripts that generate the stylesheet and the icons.
- `tests/`: an invisible, isolated GNOME to try changes without touching your session.

The lock screen stays your system's own.

## Wallpapers

The original images come from [Wallhaven](https://wallhaven.cc) and belong to their authors. Here they were cut into layers and animated. [CREDITS.md](CREDITS.md) links to each original. If you are the author of one of them and want it removed, open an issue.

## Fonts

Barlow Semi Condensed, Rubik, Zen Maru Gothic and JetBrains Mono, under the SIL Open Font License 1.1. Authors and license are written in each file.
