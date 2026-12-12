; MAIN ABI used by the shared PC-98 practice menu and checkpoint code.
%define FORM_STAGE_MAX 5
%define FORM_CHARACTER_MAX 2
%define FORM_PHASE_MAX 9
%define FORM_STOCK_MAX 5
%define FORM_POWER_MAX 80
%define FORM_BRANCH_MAX 0
%define FORM_RANK_DEFAULT 6
%define FORM_RANK_MAX 22
%define FORM_RANK_BASE -6
%define FORM_HP_MAX 8500
%define FORM_CHARACTER_3 'REIMU C'
%define FORM_CHARACTER_4 'REIMU C'
%define FORM_BRANCH_FIRST 'AUTO'
%define FORM_PHASE_MASKS 0x0f,0x0f,1,1,0x2ab,0x2ab
%define PRACTICE_RESIDENT_PTR 0x27fc
%define PRACTICE_RESIDENT_SIZE 48
%define PRACTICE_REDRAW_FLAG redraw_pending
%define PRACTICE_DRAW_PORT 0x7fd0
%define PRACTICE_RESTART_MAGIC 0x32525054 ; TPR2
%define PRACTICE_PREPARE_LIMIT 30000
%define INFO_ROWS 10
%define INFO_LABEL_INDENT 2
%define PRACTICE_KEYS 0x2538
%define PRACTICE_SHOT_MASK 0x10
%define PRACTICE_BOMB_MASK 0x20

%macro PRACTICE_VALIDATE_MID 1
    cmp byte [cs:practice_form_values],4
    jne %1
%endmacro

%macro PRACTICE_ENTRY_HP 1
    xor bx,bx
    mov bl,[cs:practice_form_values]
    cmp bl,2
    je %1
    cmp byte [cs:practice_form_values+3],1
    jne %%boss
    shl bx,1
    mov dx,[cs:practice_form_mid_hp+bx]
    jmp %1
%%boss:
    cmp bl,0
    je %%first
    cmp bl,1
    je %%second
    cmp bl,3
    jne %%later
    mov dx,900
    jmp %1
%%first:
    mov dx,2261
    cmp byte [cs:practice_form_values+4],0
    je %1
    mov dx,700
    cmp byte [cs:practice_form_values+4],3
    jne %1
    mov dx,861
    jmp %1
%%second:
    mov dx,2400
    cmp byte [cs:practice_form_values+4],0
    je %1
    mov dx,701
    cmp byte [cs:practice_form_values+4],1
    je %1
    mov dx,800
    cmp byte [cs:practice_form_values+4],2
    je %1
    mov dx,899
    jmp %1
%%later:
    xor bx,bx
    mov bl,[cs:practice_form_values+4]
    test bl,bl
    jnz %%phase_index
    inc bl
%%phase_index:
    shr bx,1
    shl bx,1
    cmp byte [cs:practice_form_values],4
    jne %%extra_hp
    mov dx,[cs:practice_form_late_hp+bx]
    jmp %1
%%extra_hp:
    mov dx,[cs:practice_form_extra_hp+bx]
%endmacro

%macro PRACTICE_HP_TABLES 0
practice_form_mid_hp: dw 301,381,0,400,0,0
practice_form_late_hp: dw 600,700,800,1500,1100
practice_form_extra_hp: dw 1800,1800,1800,1800,1300
%endmacro

%macro PRACTICE_CHECKPOINT_COMPATIBLE 1
    cmp byte [cs:practice_initial_stage],1
    je %%compatible
    cmp byte [cs:practice_initial_stage],4
    jne %1
    ; Mima replaces her sprite allocation before phase 9. Do not reuse an
    ; earlier checkpoint after that resource transition has freed its assets.
    cmp byte [cs:practice_form_values+4],9
    jne %%compatible
    cmp byte [cs:si+4],9
    jne %1
%%compatible:
%endmacro

%macro PRACTICE_READ_BOMBS 0
    mov al,[0xbde]
%endmacro

%macro PRACTICE_READ_HUD 0
    movzx ax,byte [0xb2c]
    mov [cs:practice_info_values],ax
    movzx ax,byte [0xb2d]
    mov [cs:practice_info_values+2],ax
    mov al,[0xbde]
    movzx bx,byte [0xaa6]
    mov [cs:practice_info_values+8],bx
    mov bx,[0x2802]
    test bx,bx
    jns %%rank_ready
    xor bx,bx
%%rank_ready:
    mov [cs:practice_info_values+10],bx
    mov bx,[PRACTICE_KEYS]
%endmacro

%macro PRACTICE_APPLY_RESTART 0
    les bx,[PRACTICE_RESIDENT_PTR]
    cmp byte [cs:practice_restart_values+5],0
    je %%stage
    mov al,[cs:practice_restart_values+1]
    mov [es:bx+22],al
    mov al,[cs:practice_restart_values+2]
    mov [es:bx+38],al
    mov al,[cs:practice_restart_values+3]
    mov [es:bx+26],al
    mov al,[cs:practice_restart_values+4]
    mov [es:bx+25],al
%%stage:
    mov al,[cs:practice_restart_values]
    mov [es:bx+11],al
    mov [0x8f5],al
    mov dword [es:bx+14],0
    mov word [es:bx+18],0
    mov al,[es:bx+25]
    mov [es:bx+20],al
    mov al,[es:bx+26]
    mov [es:bx+21],al
    mov byte [cs:0x10e],0xe9
    mov word [cs:0x10f],9
    mov dword [cs:0x111],0x6e69616d
    mov byte [cs:0x115],0
    mov byte [cs:0x13b],0x0e
    mov word [cs:0x13d],0x111
    mov byte [0x2b97],1
%endmacro

%macro PRACTICE_PREPARE_PLAYER 1
    mov byte [0x2b94],0
    mov byte [0x2b95],2
    cmp word [cs:practice_prepare_frames],1
    jne %1
    cmp byte [cs:practice_initial_entry],0
    je %1
    mov dword [0x2ba2],159
%endmacro

%macro PRACTICE_WRITE_RANK 0
    cmp byte [0x8f4],0
    jne %%rank_normal
    cmp ax,4
    jle %%rank_normal
    mov ax,4
%%rank_normal:
    mov [0x2802],ax
%endmacro

%macro PRACTICE_FOCUS_ROUTINES 0
; Preserve AX and return the flags expected by the movement branch.
practice_focus_test:
    push ax
    call practice_focus_hook
    test ax,0x100
    pop ax
    ret
; The solo movement adapter reads focus through this accessor. Keep the raw
; key available for replay, but let native practice options override it.
practice_focus_hook:
    mov ax,[cs:SOLO_CURRENT_INPUT]
    cmp byte [cs:target_practice],0
    je .done
    cmp byte [cs:practice_form_options+2],0
    je .force
    and ax,0xfeff
    ret
.force:
    cmp byte [cs:practice_form_options+4],0
    je .done
    or ax,0x100
.done:
    ret
%endmacro

%macro PRACTICE_SETUP_STAGE 0
    mov al,[cs:practice_form_values+9]
    sub al,6
    cbw
    cmp byte [cs:practice_form_values+2],0
    jne %%rank_limit
    cmp ax,4
    jle %%rank_ready
    mov ax,4
%%rank_limit:
    cmp ax,16
    jle %%rank_ready
    mov ax,16
%%rank_ready:
    mov [cs:practice_initial_rank],ax
%endmacro
