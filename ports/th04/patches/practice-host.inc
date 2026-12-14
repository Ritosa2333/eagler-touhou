; MAIN ABI used by the shared PC-98 practice menu and checkpoint code.
%define FORM_STAGE_MAX 6
%define FORM_CHARACTER_MAX 3
%define FORM_PHASE_MAX 17
%define FORM_STOCK_MAX 8
%define FORM_POWER_MAX 128
%define FORM_BRANCH_MAX 1
%define FORM_RANK_DEFAULT 12
%define FORM_RANK_MAX 30
%define FORM_RANK_BASE 4
%define FORM_HP_MAX 30000
%define FORM_CHARACTER_3 'MARISA A'
%define FORM_CHARACTER_4 'MARISA B'
%define FORM_BRANCH_FIRST 'MUGETSU'
%define FORM_PHASE_MASKS 0x1d,0x3d,0x09,0x05,0x36db5,0x15115,0x55
%define PRACTICE_RESIDENT_PTR 0xba86
%define PRACTICE_RESIDENT_SIZE 74
%define PRACTICE_REDRAW_FLAG practice_redraw_pending
%define PRACTICE_DRAW_PORT 0x7fe0
%define PRACTICE_RESTART_MAGIC 0x34525054 ; TPR4
%define PRACTICE_PREPARE_LIMIT 40000
%define INFO_ROWS 12
%define INFO_LABEL_INDENT 4
%define PRACTICE_KEYS 0x3974
%define PRACTICE_SHOT_MASK 0x20
%define PRACTICE_BOMB_MASK 0x10

%macro PRACTICE_VALIDATE_MID 1
    cmp byte [cs:practice_form_values],3
    jbe %1
%endmacro

%macro PRACTICE_MID_PHASES 1
    mov edx,3
    cmp byte [cs:practice_form_values],0
    jne %1
    mov edx,9
%endmacro

%macro PRACTICE_BOSS_PHASES 1
    cmp byte [cs:practice_form_values],3
    jne %%extra
    cmp byte [cs:practice_form_values+1],2
    jb %1
    mov edx,0x00000b55
%%extra:
    cmp byte [cs:practice_form_values],6
    jne %1
    cmp byte [cs:practice_form_values+8],1
    jne %1
    mov edx,0x000001bd
%endmacro

%macro PRACTICE_ENTRY_HP 1
    mov dx,FORM_HP_MAX
%endmacro

%macro PRACTICE_CHECKPOINT_COMPATIBLE 1
    ; Normal-stage Bosses and Gengetsu retain their loaded sprites while
    ; switching attacks. Mugetsu hands resources to a different encounter.
    cmp byte [cs:practice_initial_stage],5
    jbe %%compatible
    cmp byte [cs:practice_initial_stage],6
    jne %1
    cmp byte [cs:practice_initial_gengetsu],1
    jne %1
%%compatible:
%endmacro

%macro PRACTICE_READ_BOMBS 0
    les bx,[PRACTICE_RESIDENT_PTR]
    mov al,[es:bx+50]
%endmacro

%macro PRACTICE_READ_HUD 0
    les bx,[PRACTICE_RESIDENT_PTR]
    xor ax,ax
    mov al,[es:bx+11]
    test al,al
    jz %%lives_ready
    dec ax
%%lives_ready:
    mov [cs:practice_info_values],ax
    movzx ax,byte [es:bx+13]
    mov [cs:practice_info_values+2],ax
    mov al,[es:bx+50]
    movzx bx,byte [0x4664]
    mov [cs:practice_info_values+8],bx
    movzx bx,byte [0x5395]
    mov [cs:practice_info_values+10],bx
    mov bx,[PRACTICE_KEYS]
%endmacro

%macro PRACTICE_APPLY_RESTART 0
    les bx,[PRACTICE_RESIDENT_PTR]
    cmp byte [cs:practice_restart_values+5],0
    je %%stage
    mov al,[cs:practice_restart_values+1]
    mov [es:bx+15],al
    mov al,[cs:practice_restart_values+2]
    mov ah,al
    shr al,1
    add al,'0'
    mov [es:bx+18],al
    and ah,1
    mov [es:bx+25],ah
    mov al,[cs:practice_restart_values+3]
    inc al
    mov [es:bx+11],al
    mov [es:bx+12],al
    mov [es:bx+58],al
    mov al,[cs:practice_restart_values+4]
    mov [es:bx+13],al
    mov [es:bx+14],al
    mov [es:bx+59],al
%%stage:
    mov al,[cs:practice_restart_values]
    mov [es:bx+17],al
    add al,'0'
    mov [es:bx+19],al
    mov dword [cs:0x88],0x6e69616d
    mov byte [cs:0x8c],0
    mov byte [cs:0x8d],0x0e
    mov word [cs:0x8f],0x88
    mov byte [0x5392],1
%endmacro

%macro PRACTICE_SELECT_BOOT_STAGE 0
    xor al,al
    cmp byte [cs:practice_form_values+2],4
    jne %%stage_ready
    mov al,6
%%stage_ready:
%endmacro

%macro PRACTICE_PREPARE_PLAYER 1
    mov byte [0x4662],2
    mov byte [0x4669],0
    mov byte [0x466a],0
%endmacro

%macro PRACTICE_KEEP_ENCOUNTER 0
    ; A long Boss attempt must not trigger the unrelated stage midboss.
    cmp byte [cs:practice_initial_entry],2
    jne %%mid
    mov ax,[0x538a]
    dec ax
    mov [0x53c0],ax
    jmp %%input
%%mid:
    ; Stage 1's midboss immediately retreats once the map scroll accelerates.
    ; Keep its actual combat available for a dedicated practice attempt.
    cmp byte [cs:practice_initial_entry],1
    jne %%input
    cmp byte [0x5394],0
    jne %%input
    cmp byte [0x4277],2
    jbe %%input
    mov byte [0x4277],2
%%input:
%endmacro

%macro PRACTICE_OVERRIDE_FOCUS 1
    cmp byte [cs:practice_form_options+2],0
    je %%force_focus
    mov byte [0x3976],0
    jmp %1
%%force_focus:
    cmp byte [cs:practice_form_options+4],0
    je %1
    mov byte [0x3976],1
%endmacro

%macro PRACTICE_WRITE_RANK 0
    mov [0x5395],al
%endmacro

%macro PRACTICE_SETUP_STAGE 0
    mov al,[cs:practice_form_values+8]
    mov [cs:practice_initial_gengetsu],al
    xor al,al
    cmp byte [cs:practice_form_values+1],2
    jb %%character_ready
    inc al
%%character_ready:
    mov [cs:practice_initial_reimu],al
    xor bx,bx
    mov bl,[cs:practice_form_values+2]
    shl bx,1
    mov al,[cs:practice_form_values+9]
    add al,4
    cmp al,[cs:practice_native_ranks+bx]
    jae %%min_ready
    mov al,[cs:practice_native_ranks+bx]
%%min_ready:
    cmp al,[cs:practice_native_ranks+bx+1]
    jbe %%rank_ready
    mov al,[cs:practice_native_ranks+bx+1]
%%rank_ready:
    mov [cs:practice_initial_rank],al
    les bx,[PRACTICE_RESIDENT_PTR]
    mov al,[cs:practice_initial_stage]
    mov [es:bx+17],al
    mov [0x5394],al
    add al,'0'
    mov [es:bx+19],al
%endmacro

%macro PRACTICE_RANK_TABLE 0
practice_native_ranks: db 4,16,11,24,20,32,22,34,16,20
%endmacro
