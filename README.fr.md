# Bureau pour GNOME

*[Read in English](README.md)*

Un bureau de nuit pour GNOME Shell 50 : un cadre autour de l'écran, une encoche qui contient le lanceur, des îlots, une barre des tâches en bulles et 48 fonds animés avec parallaxe. Trois styles : Encre, Bandes et Ciel. Tout s'installe dans le dossier personnel, sans droits d'administration.

![Style Ciel, avec le panneau de réglages](images/sky.webp)

| Encre, lanceur | Bandes, tableau de bord |
|---|---|
| ![Encre](images/ink.webp) | ![Bandes](images/bands.webp) |

## Installer

Il faut GNOME 50 sous Wayland, un PC x86_64, un pilote Vulkan et environ 40 Mo dans le dossier personnel.

```sh
git clone https://github.com/Ta2b/aestheticFedora42-theme.git
cd aestheticFedora42-theme
./install.sh
```

Ferme ensuite ta session et rouvre-la : GNOME ne découvre une nouvelle extension, ou une nouvelle version, qu'à ce moment. Pour mettre à jour, lance `git pull`, puis de nouveau `./install.sh`.

Bureau met en pause les extensions qui tiennent la même place (Dash to Dock, Dash to Panel, Ubuntu Dock, ArcMenu, Open Bar, Top Bar Organizer, Rezmon) et les rend quand on l'arrête.

Le programme des fonds est fourni prêt à l'emploi pour les systèmes qui ont glibc 2.43 ou plus récent, comme Fedora 44. Ailleurs, `install.sh` le compile, ce qui demande [Rust](https://rustup.rs).

## Utiliser

```sh
bureau ajoute ~/Images/plage.jpg ciel   # ajoute ton propre fond à un style : encre, bandes ou ciel
bureau oublie plage                     # le retire
bureau arrete                           # rend le GNOME habituel et ses extensions
bureau active                           # remet Bureau
bureau retire                           # enlève tout, y compris les fonds ajoutés
bureau etat
```

| Raccourci | Effet |
|---|---|
| Super, ou Alt+Espace | lanceur : applications, fichiers, calculs, actions |
| Super+C, Super+S | réglages : son, alimentation, style, fond, déconnexion et extinction |
| Super+N, Super+V | notifications |
| Super+Maj+D | tableau de bord |
| Super+Maj+F | fond suivant |
| Super+Maj+S | style suivant |
| Super+Maj+B | barre en bas, à gauche, à droite |
| Super+W | vue d'ensemble de GNOME |
| Super+1 à 9 | application de la barre |

L'interface est en français si la session l'est, en anglais sinon.

Les indicateurs des autres extensions se replient derrière une flèche. Les boutons des extensions citées dans `caches`, dans `~/.config/bureau/reglages.json`, ne sont jamais montrés ; leurs extensions continuent de marcher. Sur les postes de l'école 42, les indicateurs de l'école restent toujours visibles, en plus court.

## Comment c'est fait

- `extension/` : l'interface, en acteurs natifs de GNOME. Aucun code ne tourne à chaque image : les mouvements sont confiés à Clutter, les informations arrivent par signaux.
- `coeur/` : un programme Rust (wgpu, Vulkan) qui dessine les fonds dans sa propre fenêtre, rangée sous toutes les autres. Il utilise la carte NVIDIA quand elle est là, à 60 images par seconde, sinon la puce de l'écran à 30. Il s'arrête de dessiner dès qu'une fenêtre agrandie couvre l'écran. Il fournit aussi les mesures et la recherche de fichiers.
- `donnees/` : les 48 fonds, découpés en plans, et `fonds.json`, qui décrit le mouvement de chaque plan.
- `outils/` : les scripts qui fabriquent la feuille de style et les icônes.
- `essais/` : un GNOME invisible et isolé, pour essayer sans toucher à la session ouverte.

Les textes sont côte à côte dans le code, `mot('français', 'anglais')`. L'écran de verrouillage reste celui du système.

## Fonds d'écran

Les images d'origine viennent de [Wallhaven](https://wallhaven.cc) et appartiennent à leurs auteurs. Elles ont été découpées en plans et animées ici. [CREDITS.md](CREDITS.md) renvoie à chaque original. Si tu es l'auteur de l'une d'elles et que tu veux son retrait, ouvre une issue.

## Polices

Barlow Semi Condensed, Rubik, Zen Maru Gothic et JetBrains Mono, sous licence SIL Open Font License 1.1. Auteurs et licence sont inscrits dans chaque fichier.
