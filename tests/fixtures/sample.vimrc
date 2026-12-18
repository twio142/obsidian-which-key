" Synthetic vimrc for the tests, shaped like a real one.
let mapleader = ","

exmap enew obcommand file-explorer:new-file
exmap extractSelection obcommand note-composer:extract
exmap save obcommand editor:save-file
exmap renameFile obcommand workspace:edit-file-title
exmap copyPath jsfile helpers.js { copyPath() }
exmap prevListItem jsfile helpers.js { moveListItem(-1) }
exmap nextListItem jsfile helpers.js { moveListItem(1) }
exmap toggleListType jsfile helpers.js { toggleList() }
exmap headingUp obcommand editor:heading-up
exmap headingDown obcommand editor:heading-down
exmap surroundParens surround ( )
exmap deleteParens jsfile helpers.js { deleteSurrounding('(', ')') }
exmap insertDate jscommand { editor.replaceSelection(new Date().toISOString()) }

" FILE
map <Space>fs :save<cr>
map <Space>fR :renameFile<cr>
" wk: <Space>fy copy file path
map <Space>fy :copyPath<cr>
nmap <Space>fn :enew<cr>
vmap <Space>fn :extractSelection<cr>

" LIST
map <Space>lk :prevListItem<cr>
map <Space>lj :nextListItem<cr>
map <Space>lt :toggleListType<cr>
nmap <Space>hk :headingUp<cr>

" HEADING
map <Space>hj :headingDown<cr>

" MOTION
map H ^
map L $
nnoremap Y y$
noremap <Space>x :nohl<cr>
  " indented comment, not a section

" SURROUND
omap s( :deleteParens<cr>
omap s) :deleteParens<cr>
vmap S( :surroundParens<cr>
imap <C-x>d :insertDate<cr>
imap jh <Esc>

" LEADER
nmap <leader>p "+p
nmap <Leader>y "+y

" wk: <Space>m +misc
map <Space>mz :nohl<cr>
map <Space>mq :nohl<cr>

" removals and remaps
map Q gq
unmap Q
nmap C cc
map C cc
nunmap C
map gx :copyPath<cr>
map gx :save<cr>
map gu :save<cr>
map gu :copyPath<cr>
unmap gu
unmap gJ
map :foo :bar
set clipboard=unnamed
source extra.vimrc
