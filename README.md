# Bureau for GNOME

*[Lire en français](README.fr.md)*

A night desktop for GNOME Shell 50: a screen frame, a notch that holds the launcher, floating islands, a bubble taskbar and 48 live wallpapers with parallax. Three styles: Ink, Bands and Sky. Everything goes into your home folder, no admin rights needed.

![Sky style, with the controls panel](images/sky.webp)

| Ink, launcher | Bands, dashboard |
|---|---|
| ![Ink](images/ink.webp) | ![Bands](images/bands.webp) |

## Install

You need GNOME 50 on Wayland, an x86_64 PC, a Vulkan driver and about 40 MB in your home folder.

```sh
git clone https://github.com/Ta2b/aestheticFedora42-theme.git
cd aestheticFedora42-theme
./install.sh
```

Then log out and back in: GNOME only picks up a new extension, or a new version of it, at that point. To update, run `git pull`, then `./install.sh` again.

Bureau pauses the extensions that fill the same spot (Dash to Dock, Dash to Panel, Ubuntu Dock, ArcMenu, Open Bar, Top Bar Organizer, Rezmon) and gives them back when you stop it.

The wallpaper program is provided ready to run for systems with glibc 2.43 or newer, such as Fedora 44. Elsewhere, `install.sh` compiles it, which requires [Rust](https://rustup.rs).

## Use

```sh
bureau add ~/Pictures/beach.jpg sky   # add your own wallpaper to a style: ink, bands or sky
bureau forget beach                   # remove it
bureau stop                           # go back to your usual GNOME and its extensions
bureau start                          # bring Bureau back
bureau remove                         # remove everything, including the wallpapers you added
bureau status
```

| Shortcut | What it does |
|---|---|
| Super, or Alt+Space | launcher: apps, files, calculations, actions |
| Super+C, Super+S | controls: sound, power mode, style, wallpaper, log out and power off |
| Super+N, Super+V | notifications |
| Super+Shift+D | dashboard |
| Super+Shift+F | next wallpaper |
| Super+Shift+S | next style |
| Super+Shift+B | taskbar at the bottom, on the left, on the right |
| Super+W | GNOME overview |
| Super+1 to 9 | taskbar app |

The interface is in French when your session is, and in English otherwise.

Indicators from other extensions fold behind an arrow. The buttons of the extensions listed under `caches` in `~/.config/bureau/reglages.json` are never shown; the extensions themselves keep working. On 42 school computers, the school indicators always stay visible, in a shorter form.

## How it works

- `extension/`: the interface, made of native GNOME actors. No code runs on every frame: motion is left to Clutter, and information comes in through signals.
- `coeur/`: a Rust program (wgpu, Vulkan) that draws the wallpapers in its own window, below all the others. It uses the NVIDIA card when there is one, at 60 frames per second, and otherwise the display's GPU at 30. It stops drawing as soon as a maximized window covers the screen. It also provides the system readings and the file search.
- `donnees/`: the 48 wallpapers, cut into layers, and `fonds.json`, which describes how each layer moves.
- `outils/`: scripts that generate the stylesheet and the icons.
- `essais/`: an invisible, isolated GNOME to try changes without touching your session.

The lock screen stays your system's own.

## Wallpapers

The original images come from [Wallhaven](https://wallhaven.cc) and belong to their authors. Here they were cut into layers and animated. [CREDITS.md](CREDITS.md) links to each original. If you are the author of one of them and want it removed, open an issue.

## Fonts

Barlow Semi Condensed, Rubik, Zen Maru Gothic and JetBrains Mono, under the SIL Open Font License 1.1. Authors and license are written in each file.
