# Central de Estudos

App local de estudos: interface web (PWA) + servidor Python sem dependências.
Por enquanto tem a **Biblioteca**, um leitor de PDF e EPUB para os livros guardados no computador.
Novas ferramentas entram como módulos em `static/js/` (veja o comentário no topo de `static/js/app.js`).

## Instalar

Só precisa de **Python 3.9 ou mais novo**. Não tem nada para instalar com pip: as bibliotecas de leitura
(pdf.js e epub.js) já vêm em `static/vendor/`.

### Linux

    ./central-estudos         # sobe o servidor (se preciso) e abre a janela do app
    ./install.sh              # comando `central-estudos` + atalho no menu de apps
    ./install.sh --service    # idem + servidor sobe sozinho no login (systemd --user)

### Windows

Dê dois cliques em **`CentralEstudos.bat`** (precisa do Python com "Add python.exe to PATH").

### Manualmente (qualquer sistema)

    python3 server.py         # depois abra http://127.0.0.1:8790

## Biblioteca

Os livros ficam em **`~/documents/livros`** (ou `Documents`/`Documentos`, a que existir). A pasta é criada
na primeira vez que o servidor sobe. Coloque arquivos `.pdf` e `.epub` lá dentro e crie subpastas como
quiser: o app mostra a mesma árvore. O botão "Abrir pasta" abre a pasta no gerenciador de arquivos.

- **Adicionar livros**: abre o seletor de arquivos já na pasta Downloads; dê dois cliques num livro
  (ou selecione vários) e ele é copiado para a pasta que está aberta na biblioteca. Também dá pra
  arrastar arquivos para a página. Se já existir um livro com o mesmo nome, a cópia ganha um "(2)".

- **Busca**: o campo de busca procura pelo nome do arquivo e das pastas em todo o acervo.
- **Capas**: geradas da primeira página do PDF (ou da capa do EPUB) e guardadas no servidor.
- **Progresso**: a posição de leitura é salva sozinha. Se você mover ou renomear a pasta de um livro,
  o progresso vai junto (o app reconhece o arquivo pelo nome e tamanho).
- **Continuar lendo**: a página inicial mostra os últimos livros abertos.

### Atalhos no leitor

←/→: página anterior/próxima · T: sumário · Ctrl+F: buscar no livro · F: tela cheia · Esc: voltar
PDF: + / − / 0 mudam o zoom (Ctrl + roda do mouse também). EPUB: a roda do mouse vira a página.

O botão "Aa" muda a aparência: modo noturno e páginas lado a lado no PDF; tema (escuro, sépia, claro),
fonte, tamanho, entrelinha e leitura paginada ou com rolagem no EPUB.

## Dados

Progresso e preferências ficam num JSON (com backup da versão anterior em `data.json.bak`); as capas ficam
em `covers/` na mesma pasta:

- Linux/macOS: `~/.local/share/central-estudos/`
- Windows: `%APPDATA%\central-estudos\`

Variáveis de ambiente: `ESTUDOS_LIVROS_DIR` (pasta dos livros), `ESTUDOS_DATA_DIR` (pasta dos dados)
e `ESTUDOS_PORT` (porta, padrão 8790). Os livros nunca são copiados nem alterados pelo app.
