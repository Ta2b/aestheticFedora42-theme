# aestheticFedora42-theme

A complete night setup for the computers of [42](https://42.fr), the coding school: the 42 in the name is the school, not a version of Fedora. One script gives you the whole thing, exactly as in the pictures, without admin rights:

- **the desktop**: a screen frame, a notch that holds the launcher, floating islands, a bubble taskbar and 48 live wallpapers with parallax, in three styles, Ink, Bands and Sky;
- **the terminal**: Ghostty in the colors of the desktop, with its own prompt for each style;
- **the shell**: Bash with suggestions while you type, colors, fuzzy search and a long history;
- **the rest of GNOME**: window theme, fonts, shortcuts and five extensions that go well with it.

Everything stays in your home folder, and one command takes it all out again.

![Sky style, with the controls panel](screenshots/sky.webp)

| Ink, launcher | Bands, dashboard |
|---|---|
| ![Ink](screenshots/ink.webp) | ![Bands](screenshots/bands.webp) |

## Install

On a 42 computer, open a terminal:

```sh
git clone https://github.com/Ta2b/aestheticFedora42-theme.git
cd aestheticFedora42-theme
./install.sh
```

Then log out and back in: GNOME only picks up new extensions at that point. It takes about 60 MB in your home folder. The cloned folder is only needed to update, so it can live in your goinfre. To update, run `git pull`, then `./install.sh` again.

### What the script changes

| | |
|---|---|
| Desktop | adds the extension, its fonts, its wallpapers and the `aesthetic` command. The extensions that fill the same spot (Dash to Dock, Dash to Panel, Ubuntu Dock, ArcMenu, Open Bar, Top Bar Organizer, Rezmon) are paused |
| Extensions | adds and turns on User Themes, Rounded Window Corners, Tiling Shell, Transparent Window Moving and PiP on Top. Yours stay on |
| Look | Rosé Pine theme for windows, dark mode, teal accent, Roboto and Roboto Mono, minimize and maximize buttons, no hot corner |
| Taskbar | Files, Firefox, Ghostty and VS Code first, then the apps you had pinned. GNOME's terminal gives its place to Ghostty, if it is installed |
| Shortcuts | Super+Shift+S takes a screenshot, like on Windows, and Alt+Tab goes through windows instead of apps |
| Ghostty | one line in its configuration, and the icon of GNOME's terminal. If your login shell is not Bash, Ghostty opens Bash; the login shell itself does not change |
| Bash | two lines at the end of `~/.bashrc`, and [ble.sh](https://github.com/akinomyoga/ble.sh). [Starship](https://starship.rs) and [fzf](https://github.com/junegunn/fzf) are downloaded from their official releases, and checked, if you do not have them |

What you already have is never overwritten: your own files and versions are kept, and the value of each setting is written down before it changes. `aesthetic stop` and `aesthetic remove` put those values back, except for the settings you have changed yourself since.

If you only want the desktop, without the terminal, the shell, the extensions and the settings:

```sh
./install.sh --desktop-only
```

### Outside 42

It works on any x86_64 PC with GNOME 50 on Wayland and a Vulkan driver. The wallpaper program is provided ready to run for systems with glibc 2.43 or newer, such as Fedora 44. Elsewhere, `install.sh` compiles it, which requires [Rust](https://rustup.rs). Ghostty has to be 1.2 or newer; without it, the script says so, skips the terminal part and leaves GNOME's terminal in the taskbar. The shell also uses eza and bat when they are there, as they are at 42.

## Use

```sh
aesthetic add ~/Pictures/beach.jpg sky   # add your own wallpaper to a style: ink, bands or sky
aesthetic forget beach                   # remove it
aesthetic stop                           # go back to your usual GNOME and its extensions
aesthetic start                          # bring the theme back
aesthetic remove                         # remove everything, including the wallpapers you added
aesthetic status
aesthetic terminal off                   # Ghostty as it was before, "on" to dress it again
```

### Terminal

Colors, font, outline, title bar and prompt all follow the style, including in the windows already open: a caption box cut at an angle for Ink, a striped label for Bands, round pills and a star for Sky.

![The terminal in the three styles](screenshots/terminal.webp)

| In the shell | What it does |
|---|---|
| dimmed text while typing | a suggestion from your history: the right arrow accepts it |
| Up, Down | search the history for what is already typed |
| Ctrl+R, Ctrl+T, Alt+C | fuzzy search in the history, the files, the folders |
| `ll`, `la`, `lt` | details with the Git status, hidden files, tree |
| `src` | the same as `cd src` |

Your own settings always have the last word: write them in `~/.bashrc` after the two lines of the theme, in `~/.blerc`, in `~/.inputrc` or in Ghostty's configuration. The files of the theme are in `~/.config/aesthetic/bash`, and every update replaces them.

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
| Super+Shift+S | screenshot |
| Super+1 to 9 | taskbar app |

The interface is in French when your session is, and in English otherwise.

Apps that keep running after their window is closed, such as Discord or Steam, get an icon next to the indicators: left click brings them back, right click opens their own menu, with the line that quits them. Flatpak apps running without a window show up there too, even when they offer no icon.

Indicators from other extensions fold behind an arrow. The buttons of the extensions listed under `hidden` in `~/.config/aesthetic/settings.json` are never shown; the extensions themselves keep working. On 42 school computers, the school indicators always stay visible, in a shorter form.

## How it works

- `extension/`: the interface, made of native GNOME actors. No code runs on every frame: motion is left to Clutter, and information comes in through signals.
- `setup/`: what goes around the desktop: the shell files, and copies of the extensions, the window theme and ble.sh. `extension/setup.js` puts them in place and takes them out.
- `engine/`: a Rust program (wgpu, Vulkan) that draws the wallpapers in its own window, below all the others. It uses the NVIDIA card when there is one, at 60 frames per second, and otherwise the display's GPU at 30. It stops drawing as soon as a maximized window covers the screen. It also provides the system readings and the file search.
- `assets/`: the 48 wallpapers, cut into layers, and `wallpapers.json`, which describes how each layer moves.
- `tools/`: scripts that generate the stylesheet and the icons.
- `tests/`: an invisible, isolated GNOME to try changes without touching your session.

The lock screen stays your system's own.

## Wallpapers

The original images come from [Wallhaven](https://wallhaven.cc) and belong to their authors. Here they were cut into layers and animated. [CREDITS.md](CREDITS.md) links to each original. If you are the author of one of them and want it removed, open an issue.

## Other people's work

The extensions, the window theme, ble.sh and the fonts are the work of others, included here so that everybody gets the same versions. They are unchanged, apart from two files nothing here uses and one line of ble.sh that held the path it was installed from. [CREDITS.md](CREDITS.md) lists their authors and licenses.
