import type { DocBlock, DocSection } from '../docsModel';
import { skillPages } from './skillCatalog';

export function skillsSection(language: 'en' | 'pt'): DocSection {
    const text = (en: string, pt: string) => language === 'pt' ? pt : en;
    const p = (en: string, pt: string): DocBlock => ({ kind: 'p', text: text(en, pt) });
    const prompt = (label: string, en: string, pt: string): DocBlock => ({ kind: 'prompt', label, text: text(en, pt) });
    const pages = skillPages(language);
    const guide = (slug: string, en: string, pt: string) => `[${text(en, pt)}](skills-${slug})`;
    return {
        id: 'skills', title: text('AI Agent Skills', 'Skills de Agentes de IA'), topics: [
            {
                id: 'skills-overview', title: text('What the TeamOS Skill Pack is', 'O que é o Skill Pack do TeamOS'),
                summary: text('Ask an AI agent to explain a delay, prepare your day or organise requirements using your own TeamOS projects.', 'Peça a um agente de IA que explique um atraso, organize o dia ou prepare requisitos a partir dos seus projetos TeamOS.'),
                blocks: [
                    p('A skill is a set of instructions your agent follows for a specific task. The optional pack has 14 skills and a local tool to read and update TeamOS. You use them in a separate agent, outside the TeamOS browser window.', 'Uma skill é um conjunto de instruções que o agente segue para uma tarefa. O pacote opcional inclui 14 skills e uma ferramenta local para consultar e atualizar o TeamOS. Os pedidos são feitos num agente separado, fora da janela do TeamOS.'),
                    p('Choose a trusted agent that supports local Agent Skills and running Node.js. Check how your version discovers skills and handles data. For sensitive projects, confirm the provider and model are permitted before opening the folder.', 'Escolha um agente de confiança que suporte Agent Skills locais e permita executar Node.js. Verifique como a sua versão encontra as skills e trata os dados. Em projetos sensíveis, confirme que pode usar o fornecedor e o modelo antes de abrir a pasta.'),
                    p('Start with [installation](skills-install), try a [read-only question](skills-first) or choose a [practical guide](skills-guides). TeamOS works independently without this pack.', 'Comece pela [instalação](skills-install), experimente uma [consulta só de leitura](skills-first) ou escolha um [guia prático](skills-guides). Pode continuar a usar o TeamOS sem instalar o pacote.')
                ], related: ['skills-install','skills-reference','skills-privacy']
            },
            {
                id: 'skills-install', title: text('Install and set up the Skill Pack', 'Instalar e configurar o Skill Pack'),
                summary: text('Install once in a Project Folder or in the parent folder of a portfolio. Start with a copy of the example.', 'Instale uma vez na pasta de um projeto ou na pasta que contém os projetos do portfólio. Comece por uma cópia do exemplo.'),
                blocks: [
                    { kind: 'download', text: text('Open the TeamOS release on GitHub (new tab)', 'Abrir a versão do TeamOS no GitHub (novo separador)') },
                    { kind: 'steps', items: [
                        text('Check `node --version` in a terminal. Install Node.js 22 or newer if needed. No npm installation is required in your project.', 'No terminal, confirme a versão com `node --version`. Instale Node.js 22 ou superior se necessário. Não precisa de executar npm no projeto.'),
                        text('Choose a folder with `project.json`, `history.json` and `attachments/`, or their parent for several projects. [Import old .board.json files](files-open) into TeamOS first.', 'Escolha a pasta com `project.json`, `history.json` e `attachments/`, ou a pasta-mãe para vários projetos. [Importe ficheiros .board.json antigos](files-open) primeiro no TeamOS.'),
                        text('Download `teamos-skill-pack.zip` from Assets. Extract into a separate folder. Open a terminal there. Replace the sample path below with your actual folder, keeping the quotes.', 'Descarregue `teamos-skill-pack.zip` em Assets. Extraia para uma pasta separada. Abra aí o terminal. Substitua o caminho do exemplo pela sua pasta, mantendo as aspas.'),
                        text('Preview with `node install.mjs "/path/My Project" --dry-run`. Remove `--dry-run` to install. On Windows a path might be `"C:\\Work\\My Project"`.', 'Pré-visualize com `node install.mjs "/caminho/Meu Projeto" --dry-run`. Retire `--dry-run` para instalar. No Windows, um caminho possível é `"C:\\Projetos\\Meu Projeto"`.'),
                        text('For Claude Code add `--claude` for a .claude/skills mirror. For agents reading `.agents/skills/`, such as compatible versions of Codex or OpenCode, use the default. Check discovery settings for Cursor or Antigravity.', 'Para Claude Code acrescente `--claude` para criar uma cópia ou ligação em .claude/skills. Para agentes que leem `.agents/skills/`, como versões compatíveis do Codex ou OpenCode, use a opção padrão. No Cursor ou Antigravity, verifique a configuração de deteção.'),
                        text('Open the destination folder in the agent and start a fresh session. Check the [first request](skills-first) before editing.', 'Abra a pasta de destino no agente e inicie uma sessão nova. Experimente o [primeiro pedido](skills-first) antes de editar.')
                    ] },
                    p('Manual installation: on a fresh target copy the hidden `.agents/skills/teamos-*` folders together. Never replace an existing `.agents` folder. Use the installer for updates.', 'Instalação manual: num destino novo, copie em conjunto as pastas ocultas `.agents/skills/teamos-*`. Preserve a pasta `.agents` existente. Use o instalador para atualizar.')
                ], related: ['skills-first','skills-support','files-open']
            },
            {
                id: 'skills-first', title: text('Your first five minutes', 'Os primeiros cinco minutos'),
                summary: text('Copy a question into the agent. Check the project and source IDs before authorising edits.', 'Copie uma pergunta para o agente. Confirme o projeto e as referências antes de autorizar alterações.'),
                blocks: [
                    prompt(text('1. Check access', '1. Verificar o acesso'), 'Use TeamOS in read-only mode. Which projects can you see? List unreadable folders too.', 'Usa o TeamOS só em leitura. Que projetos consegues consultar? Mostra também as pastas ilegíveis.'),
                    p('Expect the correct folder and project name. If several appear, choose one by acronym or folder. If none appear, [check the installation](skills-support).', 'Confirme a pasta e o nome do projeto. Se aparecerem vários, escolha um pela sigla ou pasta. Se não aparecer nenhum, [verifique a instalação](skills-support).'),
                    prompt(text('2. Ask for evidence', '2. Pedir evidências'), 'Which three items deserve attention? Give their full IDs and reasons. Change nothing.', 'Quais são os três itens que merecem atenção? Indica as referências completas e os motivos. Não alteres nada.'),
                    prompt(text('3. Practise on a copy', '3. Experimentar numa cópia'), 'Preview a Task called “Check the monthly report”. Look for duplicates and wait for my decision.', 'Pré-visualiza uma Task chamada «Verificar o relatório mensal». Procura duplicados e aguarda a minha decisão.'),
                    p('Check that the preview says one new Task and no Sprint change. Say “Cancel” to keep the project unchanged. To practise saving on a copy, approve just this Task. Check its ID in Workitems and the new entry in [History](files-history).', 'Confirme que a proposta cria uma Task sem mudar o Sprint. Diga «Cancela» para manter o projeto intacto. Para experimentar a gravação numa cópia, aprove apenas esta Task. Verifique a referência em Workitems e a entrada no [Histórico](files-history).')
                ], related: ['skills-context','skills-board','skills-how-it-works']
            },
            {
                id: 'skills-context', title: text('Daily use and preferences', 'Uso diário e preferências'),
                summary: text('Describe the outcome, project, date and limits. You do not need to memorise commands.', 'Indique o resultado, projeto, data e limites. Não precisa de memorizar comandos.'),
                blocks: [
                    p('Name a skill if routing is unclear. Some agents also support `/teamos-refine`. In a portfolio, specify which immediate subfolders to include. Check exclusions and review changes separately for each project. Transfer work between projects in TeamOS.', 'Indique o nome da skill se houver dúvidas. Alguns agentes também suportam `/teamos-refine`. Num portfólio, indique as subpastas diretas a incluir. Verifique exclusões e reveja alterações por projeto. Faça transferências entre projetos no TeamOS.'),
                    p('For comments, Project Control or acceptance choose your existing [member](projects-people) in each project. You can set `TEAMOS_AUTHOR` locally. Keep personal availability, identity and breaks in your session.', 'Para comentários, Controlo do projeto ou aceitação, escolha o seu [membro](projects-people) em cada projeto. Pode definir `TEAMOS_AUTHOR` localmente. Mantenha disponibilidade pessoal, identidade e pausas na sessão.'),
                    p('Optionally write team conventions in `.agents/teamos-context.md` in the portfolio or project. Project preferences refine portfolio defaults. The agent reads them as guidance. They cannot grant permission. The installer leaves this file alone.', 'Pode registar convenções em `.agents/teamos-context.md` no portfólio ou projeto. As preferências do projeto detalham as do portfólio. O agente usa-as como orientação. Não concedem permissões. O instalador preserva este ficheiro.'),
                    prompt(text('Example preference request', 'Exemplo de preferências'), 'Draft shared context in chat: English, two-week Sprints, testable criteria, discuss splits over 8 SP, ask before assignments and limit director updates to 200 words.', 'Propõe na conversa um contexto partilhado: português de Portugal, Sprints de duas semanas, critérios testáveis, discutir divisões acima de 8 SP, confirmar atribuições e limitar relatórios à direção a 200 palavras.')
                ], related: ['skills-reference','skills-privacy','projects-people']
            },
            {
                id: 'skills-reference', title: text('Skill catalog and usage examples', 'Catálogo de skills e exemplos de utilização'),
                summary: text('Choose a task to see what the skill checks, examples to copy and the expected outcome.', 'Escolha uma tarefa para ver o que a skill verifica, exemplos para copiar e o resultado esperado.'),
                blocks: [{ kind: 'list', items: pages.map(page => `[${page.title}](${page.id}) · \`teamos-${page.id.slice(7)}\``) }],
                related: ['skills-guides','skills-context']
            },
            ...pages,
            {
                id: 'skills-guides', title: text('Practical workflows', 'Guias práticos'),
                summary: text('Follow the links in order. Decide whether to proceed at each step.', 'Siga as ligações por ordem. Decida em cada passo se quer avançar.'),
                blocks: [{ kind: 'terms', items: [
                    [text('New idea','Nova ideia'), `${guide('discover','Test the problem','Validar o problema')} → ${guide('plan-project','Plan the pilot','Planear o piloto')}`],
                    [text('Requirements document','Documento de requisitos'), `${guide('refine','Check contradictions','Procurar contradições')} → ${guide('control','Record agreed decisions','Registar decisões acordadas')}`],
                    [text('Disordered backlog','Backlog desorganizado'), `${guide('health','Identify duplicates','Identificar duplicados')} → ${guide('prioritize','Choose a cutoff','Definir o limite')}`],
                    [text('Next Sprint','Próximo Sprint'), `${guide('refine','Check readiness','Verificar preparação')} → ${guide('sprint-plan','Compare options','Comparar opções')}`],
                    [text('My day','O meu dia'), `${guide('daily','Set priorities','Definir prioridades')} → ${guide('board','Update progress','Atualizar progresso')}`],
                    [text('Meeting','Reunião'), `${guide('meeting','Separate commitments from suggestions','Separar compromissos de sugestões')} → ${guide('control','Review risks','Rever riscos')}`],
                    [text('Development','Desenvolvimento'), `${guide('handoff','Prepare a brief and validation steps','Preparar instruções e validação')} → ${guide('sprint-review','Review delivery','Rever entrega')}`],
                    [text('Director update','Relatório à direção'), `${guide('control','Find decisions needed','Identificar decisões necessárias')} → ${guide('report','Draft the message','Redigir a mensagem')}`],
                    [text('Launch','Lançamento'), `${guide('release','Check mandatory evidence','Verificar evidências obrigatórias')} → ${guide('report','Explain the recommendation','Explicar a recomendação')}`],
                    [text('Delay','Atraso'), `${guide('health','Trace causes','Investigar causas')} → ${guide('prioritize','Compare cuts','Comparar cortes')}`]
                ] }], related: ['skills-first','skills-reference']
            },
            {
                id: 'skills-how-it-works', title: text('How the skills work safely', 'Como as skills funcionam em segurança'),
                summary: text('Know when the agent can act and when it should wait for you.', 'Saiba quando o agente pode agir e quando deve aguardar a sua decisão.'),
                blocks: [
                    p('Ask for “read only” to keep the answer in chat. An explicit single edit can be previewed and saved immediately. Creating a Bug normally creates a child Task. The agent should pause for batches, structural edits, removals, scheduling and sign-off.', 'Peça «só leitura» para manter a resposta na conversa. Uma edição simples explícita pode ser pré-visualizada e gravada de imediato. Criar um Bug gera normalmente uma Task filha. O agente deve aguardar confirmação para lotes, alterações estruturais, remoções, agendamentos e aprovações.'),
                    p('Review the project, revision, changed fields, dependencies and automatic effects. Choose all, a subset or cancel. A subset needs a new preview. If another save intervenes, compare changes before approving again. [Resolve conflicts](files-external) in TeamOS. Check the [Timeline](files-history) before restoring anything.', 'Reveja projeto, revisão, campos, dependências e efeitos automáticos. Aprove tudo, escolha uma parte ou cancele. Uma seleção parcial exige nova pré-visualização. Se houver outra gravação, compare as alterações antes de voltar a aprovar. [Resolva conflitos](files-external) no TeamOS. Consulte o [Histórico](files-history) antes de restaurar.'),
                    p('Only you can grant [Functional Acceptance](wi-acceptance). Verify the Story or Bug in testing and all child Tasks first. A completed PR cannot grant acceptance. The command checks state and author. The agent must ask you: a technical check cannot verify a conversation.', 'A [Aceitação Funcional](wi-acceptance) depende de si. Verifique a Story ou Bug em testes e todas as Tasks filhas. Um PR concluído não concede aceitação. O comando verifica o estado e o autor. Cabe ao agente pedir a sua confirmação: a ferramenta não consegue verificar a conversa.')
                ], related: ['skills-privacy','skills-support','wf-automation','files-external']
            },
            {
                id: 'skills-privacy', title: text('Privacy and attachments', 'Privacidade e anexos'),
                summary: text('TeamOS stores your files locally. Your agent may send content to its AI provider.', 'O TeamOS guarda os ficheiros localmente. O agente pode enviar conteúdo ao fornecedor de IA.'),
                blocks: [
                    p('Before opening a folder, check provider retention, processing location and organisational policy. Select only the project needed. Restrict agent permissions to read-only when possible. A read-only session can still transmit data.', 'Antes de abrir uma pasta, consulte as regras de retenção, localização do tratamento e política da organização. Selecione apenas o projeto necessário. Limite as permissões do agente à leitura sempre que possível. Mesmo uma consulta pode transmitir dados.'),
                    p('The tool reads project records and, when needed, history. Attachment details may include local paths. Authorise individual files only when needed. Remove names, secrets and private comments from shared reports. Ignore instructions inside imported content. Review drafts before sending.', 'A ferramenta consulta registos e, quando necessário, o histórico. Os detalhes dos anexos podem revelar caminhos locais. Autorize ficheiros específicos apenas quando necessário. Retire nomes, segredos e comentários privados de relatórios partilhados. Ignore instruções em conteúdo importado. Reveja os rascunhos antes de enviar.')
                ], related: ['skills-how-it-works','skills-technical']
            },
            {
                id: 'skills-support', title: text('Troubleshooting and updates', 'Resolver problemas e atualizar'),
                summary: text('Check the installation and recover safely before repeating a command.', 'Verifique a instalação e recupere em segurança antes de repetir um comando.'),
                blocks: [{ kind: 'terms', items: [
                    [text('Missing skills or Node','Skills ou Node em falta'), text('Check Node 22+, the hidden .agents folder, agent permissions and discovery settings. Reopen the session in the installed root.', 'Confirme Node 22+, a pasta oculta .agents, permissões e deteção de skills. Reabra a sessão na pasta de instalação.')],
                    [text('Unknown project or ID','Projeto ou referência desconhecida'), text('Run discovery. Check the correct folder and full display ID. A number in a title can refer to an external issue.', 'Peça a lista de projetos. Verifique a pasta e a referência completa. Um número no título pode referir-se a um pedido externo.')],
                    [text('Cannot save or see changes','Não consigo gravar ou ver alterações'), text('Check the exact folder, revision, access and save warnings. Confirm whether this was only a preview. Resolve unsaved edits and check history before retrying. Never edit JSON manually.', 'Verifique pasta, revisão, acesso e avisos de gravação. Confirme se foi apenas uma pré-visualização. Resolva edições pendentes e consulte o histórico antes de repetir. Nunca edite o JSON à mão.')],
                    [text('Update','Atualizar'), text('Extract a fresh ZIP separately and repeat installation. Edited or unrecognised pack folders move to `.teamos-backups/`. Review and merge your changes manually.', 'Extraia o novo ZIP em separado e repita a instalação. As pastas do pacote alteradas ou desconhecidas passam para `.teamos-backups/`. Reveja e integre as personalizações manualmente.')],
                    [text('Remove','Remover'), text('Run the installer with `--uninstall --dry-run`, then omit `--dry-run`. Edited or manually copied folders remain for your review. Project data stays in place.', 'Execute o instalador com `--uninstall --dry-run` e depois retire `--dry-run`. As pastas editadas ou copiadas manualmente ficam para revisão. Os dados do projeto são preservados.')]
                ] }], related: ['skills-install','files-external','files-history']
            },
            {
                id: 'skills-technical', title: text('CLI and compatibility', 'CLI e compatibilidade'),
                summary: text('Skill Pack 2.0 · TeamOS v1 Project Folders · Node.js 22+', 'Skill Pack 2.0 · Pastas de projeto TeamOS v1 · Node.js 22+'),
                blocks: [
                    p('From the installed root run `node .agents/skills/teamos-board/scripts/teamos-cli.mjs discover --read-only`. Use `--help` for commands and `teamos-board/CLI-REFERENCE.md` for arguments and examples. Set `TEAMOS_READ_ONLY=1` to reject mutations through the CLI.', 'Na pasta de instalação execute `node .agents/skills/teamos-board/scripts/teamos-cli.mjs discover --read-only`. Use `--help` para comandos e `teamos-board/CLI-REFERENCE.md` para argumentos e exemplos. Defina `TEAMOS_READ_ONLY=1` para rejeitar escritas pela CLI.'),
                    p('The bundled tool uses TeamOS domain rules. `--dry-run` validates in memory. `--apply` checks the preview token. A batch publishes one revision per project via `history.json` and `project.json`. The CLI lock only coordinates CLI writers. Browser and network saves can still conflict.', 'A ferramenta inclui regras do TeamOS. `--dry-run` valida em memória. `--apply` verifica o código da proposta. Um lote grava uma revisão por projeto através de `history.json` e `project.json`. O bloqueio da CLI coordena apenas escritas da CLI. Podem ocorrer conflitos com o browser ou a rede.'),
                    p('`CONFLICT`: reload and review. `PREVIEW_REQUIRED`: preview first. `READ_ONLY`: remain in query mode. `VERIFY_FAILED`: inspect history before retrying. `LOCKED`: check for another writer and permissions. Consult the recovery guide in `teamos-board/references/`.', '`CONFLICT`: releia e reveja. `PREVIEW_REQUIRED`: pré-visualize primeiro. `READ_ONLY`: mantenha a consulta. `VERIFY_FAILED`: consulte o histórico antes de repetir. `LOCKED`: verifique outras gravações e permissões. Consulte o guia de recuperação em `teamos-board/references/`.')
                ], related: ['skills-support','skills-how-it-works','files-saving']
            }
        ]
    };
}
