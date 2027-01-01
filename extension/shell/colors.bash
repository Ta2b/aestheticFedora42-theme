# Colors of the shell, in keeping with the desktop. One line in ~/.bashrc is enough, after ble.sh and before ble-attach if you use it:
#   [[ ! -r ~/.config/aesthetic/terminal/colors.bash ]] || source ~/.config/aesthetic/terminal/colors.bash
# Works in any terminal: in Ghostty the 16 colors are those of the style, elsewhere the prompt brings its own.
[[ $- == *i* && ${TERM:-dumb} != @(dumb|linux) ]] || return 0
_aesthetic=${BASH_SOURCE[0]%/*} _aesthetic_style=

if [[ ${TERM_PROGRAM-} == ghostty ]]; then
    _aesthetic_accent=20 _aesthetic_soft=19 _aesthetic_muted=21 _aesthetic_line=26
else
    _aesthetic_accent=5 _aesthetic_soft=8 _aesthetic_muted=8 _aesthetic_line=8
fi
if [[ ! ${STARSHIP_CONFIG-} && ${COLORTERM-} == @(truecolor|24bit) ]]; then export STARSHIP_CONFIG=$_aesthetic/starship-rgb.toml; fi
export BAT_THEME=${BAT_THEME:-ansi}
export FZF_DEFAULT_OPTS="${FZF_DEFAULT_OPTS-} --color=16,fg+:15:bold,bg+:$_aesthetic_soft,gutter:-1,hl:$_aesthetic_accent,hl+:$_aesthetic_accent,pointer:$_aesthetic_accent,marker:$_aesthetic_accent,prompt:$_aesthetic_accent,spinner:$_aesthetic_accent,info:8,header:8,border:$_aesthetic_line,label:7"
# eza: names stand out, everything around them stays quiet
export EZA_COLORS='ur=90:uw=90:ux=90:ue=32:gr=90:gw=90:gx=90:tr=90:tw=90:tx=90:su=33:sf=33:xa=90:xx=90:uu=37:un=33:gu=37:gn=33:sn=37:sb=90:da=90:lp=36:ga=32:gm=33:gd=31:gv=36:gt=36:gi=90:gc=1;31'
export GCC_COLORS='error=01;31:warning=01;33:note=01;36:caret=01;32:locus=01:quote=01'

# ble.sh: what is being typed. Only the 16 colors of the terminal, so that open windows follow a change of style.
_aesthetic_faces() { # command, builtin, option, string, variable, path
    local command=$1 builtin=$2 option=$3 string=$4 variable=$5 path=$6
    ble-face auto_complete=fg=8 syntax_comment=fg=8,italic disabled=fg=8 varname_unset=fg=8 \
        region=fg=15,bg=8 region_target=fg=0,bg=7 region_match=fg=0,bg=3 region_insert=fg=8 overwrite_mode=fg=0,bg=6 \
        syntax_command="$command" command_file="$command" command_alias="$command" command_function="$command" command_directory="$path,underline" \
        command_builtin="$builtin" command_builtin_dot="$builtin" command_keyword="$builtin" command_jobs="$builtin" command_suffix=fg=0,bg=2 command_suffix_new=fg=0,bg=3 \
        argument_option="$option" argument_error=fg=1,underline syntax_error=fg=1,underline \
        syntax_quoted="$string" syntax_quotation="$string" syntax_document="$string" syntax_document_begin="$string" syntax_escape=fg=6 syntax_glob=fg=3,bold syntax_brace=fg=6 syntax_tilde="$path" syntax_history_expansion=fg=0,bg=3 \
        syntax_varname="$variable" syntax_param_expansion="$variable" syntax_expr="$variable" syntax_function_name="$command" \
        varname_array="$variable" varname_hash="$variable" varname_number="$variable" varname_expr="$variable" varname_readonly="$variable" varname_transform="$variable" varname_export="$variable" varname_new="$variable" varname_empty="$variable" \
        filename_directory="$path,underline" filename_directory_sticky="$path,underline" filename_link=fg=6,underline filename_executable="$command,underline" filename_orphan=fg=1,underline filename_warning=fg=1,underline filename_url="$path,underline" \
        menu_filter_fixed=bold menu_filter_input=fg=0,bg=3 menu_complete_match=bold menu_complete_selected=fg=0,bg=7 \
        prompt_status_line=fg=7,bg=0 vbell=reverse vbell_erase=none cmdinfo_cd_cdpath=fg=0,bg=6
}
_aesthetic_follow() { # reads one word before each prompt, and does nothing more unless the style has changed
    local status=$? style=
    { read -r style < "$_aesthetic/style"; } 2>/dev/null
    [[ $style && $style != "$_aesthetic_style" ]] || return "$status"
    _aesthetic_style=$style
    case $style in
        ink) _aesthetic_faces fg=15,bold fg=15,bold fg=7 fg=3 fg=1 fg=15 ;;        # white on black, the red for what changes
        bands) _aesthetic_faces fg=2,bold fg=3,bold fg=6 fg=3 fg=9 fg=4 ;;         # the four stripes
        *) _aesthetic_faces fg=14,bold fg=13,bold fg=12 fg=10 fg=11 fg=6 ;;        # neon on violet
    esac
    return "$status"
}
_aesthetic_greeting() {
    [[ -t 1 && ! ${AESTHETIC_NO_GREETING-} ]] || return 0
    local st=sky name=Sky cols=${COLUMNS:-80}
    { read -r st < "$_aesthetic/style"; } 2>/dev/null
    case $st in
        ink) name=Ink ;;
        bands) name=Bands ;;
        *) st=sky name=Sky ;;
    esac
    local max_w=54
    (( cols - 4 < max_w )) && max_w=$(( cols - 4 ))
    (( max_w < 38 )) && max_w=38
    local inner=$(( max_w - 2 )) border="" i
    printf -v border '%*s' "$inner" ''
    border=${border// /─}
    local kver now term_name
    read -r _ _ kver _ < /proc/version
    kver=${kver%%-*}
    printf -v now '%(%H:%M)T' -1
    term_name=${TERM_PROGRAM:-terminal}

    local c_ln c_ac c_fg c_mut c_cy c_gr c_r=$'\e[m'
    if [[ ${TERM_PROGRAM-} == ghostty ]]; then
        c_ln=$'\e[38;5;26m' c_ac=$'\e[38;5;20m' c_fg=$'\e[1;37m' c_mut=$'\e[38;5;21m' c_cy=$'\e[36m' c_gr=$'\e[32m'
    else
        c_ln=$'\e[90m' c_ac=$'\e[35m' c_fg=$'\e[1;37m' c_mut=$'\e[90m' c_cy=$'\e[36m' c_gr=$'\e[32m'
    fi
    local bar1="${c_ac}│${c_r}" bar2="${c_ac}│${c_r}" bar_w=1
    if [[ $st == bands ]]; then
        if [[ ${TERM_PROGRAM-} == ghostty ]]; then
            bar1=$'\e[38;5;22m▌\e[38;5;23m▌'"${c_r}" bar2=$'\e[38;5;24m▌\e[38;5;25m▌'"${c_r}"
        else
            bar1=$'\e[32m▌\e[36m▌'"${c_r}" bar2=$'\e[33m▌\e[31m▌'"${c_r}"
        fi
        bar_w=2
    fi

    local l1_plain="Fedora 42 · $name" l2_plain="  bash ${BASH_VERSINFO[0]}.${BASH_VERSINFO[1]} · $kver · $term_name"
    local p1=$(( inner - 2 - bar_w - 1 - ${#l1_plain} - ${#now} ))
    (( p1 < 1 )) && p1=1
    local p2=$(( inner - 2 - bar_w - 1 - ${#l2_plain} ))
    (( p2 < 0 )) && p2=0
    local sp1="" sp2=""
    printf -v sp1 '%*s' "$p1" ''
    printf -v sp2 '%*s' "$p2" ''

    printf '\n%s╭%s╮%s\n' "$c_ln" "$border" "$c_r"
    printf '%s│ %s%s %sFedora 42 %s· %s%s%s%s%s %s│%s\n' "$c_ln" "$c_r" "$bar1" "$c_fg" "$c_ac" "$name" "$c_r" "$sp1" "$c_mut" "$now" "$c_ln" "$c_r"
    printf '%s│ %s%s %s  bash %s.%s%s · %s · %s%s%s%s %s│%s\n' "$c_ln" "$c_r" "$bar2" "$c_cy" "${BASH_VERSINFO[0]}" "${BASH_VERSINFO[1]}" "$c_mut" "$kver" "$c_gr" "$term_name" "$c_r" "$sp2" "$c_ln" "$c_r"
    printf '%s╰%s╯%s\n' "$c_ln" "$border" "$c_r"
}

if [[ ${BLE_VERSION-} ]]; then
    # the prompt already says how a command ended and how long it took; fold old prompts cleanly
    bleopt exec_errexit_mark= exec_elapsed_mark= exec_exit_mark= prompt_eol_mark=$'\e[90m⏎\e[m'
    bleopt prompt_ps1_transient=always
    if [[ ${TERM_PROGRAM-} == ghostty ]]; then
        bleopt prompt_ps1_final=$'\e[38;5;21m› \e[m'
    else
        bleopt prompt_ps1_final=$'\e[90m› \e[m'
    fi
    _aesthetic_follow; blehook PRECMD+=_aesthetic_follow
fi
if [[ ! ${_aesthetic_greeted-} ]]; then
    _aesthetic_greeted=1
    _aesthetic_greeting
fi
