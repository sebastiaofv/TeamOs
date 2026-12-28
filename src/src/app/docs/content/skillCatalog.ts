import type { DocTopic } from '../docsModel';
import { SKILL_SLUGS } from '../docsTopics';

type Entry = [title: string, purpose: string, example: string, basic: string, intermediate: string, advanced: string];
type Skill = typeof SKILL_SLUGS[number];

const catalog: Record<Skill, { en: Entry; pt: Entry; related: string; readOnly?: boolean }> = {
    board: {
        related: 'wf-board',
        en: ['Manage everyday work', 'Find, create or update work, comments, dependencies and blockers. Check for an existing item before creating another.',
            'A Safari defect matches an open Bug. Check the environment, then approve adding the new evidence as a comment. A new Bug normally creates a child Task too.',
            'Which workitems are blocked and why?', 'Look for a Safari dialog clipping Bug. Show possible duplicates before creating anything.', 'Trace the dependencies of TOS-TK-394. Propose the smallest change that would unblock it and explain the consequences.'],
        pt: ['Gerir o trabalho diário', 'Pesquise, crie ou atualize trabalho, comentários, dependências e bloqueios. Verifique se o pedido já existe antes de o registar.',
            'O problema no Safari coincide com um Bug aberto. Verifique o ambiente e aprove um comentário com os novos dados. Um Bug novo cria normalmente uma Task filha.',
            'Que workitems estão bloqueados e porquê?', 'Procura um Bug sobre uma janela cortada no Safari. Mostra possíveis duplicados antes de criares algo.', 'Segue as dependências da TOS-TK-394. Propõe a alteração mínima para a desbloquear e explica o impacto.']
    },
    discover: {
        related: 'skills-plan-project', readOnly: true,
        en: ['Explore a product idea', 'Investigate the user problem, alternatives and success measure before choosing features.',
            'A request for a staffing dashboard may really be about monthly hours. Agree on a small test with coordinators. Keep the resulting brief in the conversation until the team agrees to plan it.',
            'I have an idea for tracking hours. Ask me one question at a time.', 'Compare a monthly hours report with an allocation forecast. What should we validate first?', 'Challenge the need for a staffing dashboard. Define the smallest useful experiment, exclusions and a stopping rule.'],
        pt: ['Explorar uma ideia de produto', 'Investigue o problema, as alternativas e a medida de sucesso antes de escolher funcionalidades.',
            'Um pedido de painel de alocações pode esconder a necessidade de consultar horas mensais. Acorde um teste com coordenadores. A proposta fica na conversa até a equipa decidir planear.',
            'Tenho uma ideia para registar horas. Faz-me uma pergunta de cada vez.', 'Compara um relatório mensal de horas com uma previsão de alocação. O que devemos validar primeiro?', 'Questiona a necessidade de um painel de alocações. Define uma experiência mínima, exclusões e a condição para parar.']
    },
    'plan-project': {
        related: 'plan-roadmap',
        en: ['Plan a project', 'Choose guided discovery or a quick plan. Prepare a project, Phases, Milestones, Epics, Stories, Risks and Deliverables.',
            'For a mobile pilot, agree the audience and first measurable outcome. Approve the project folder separately, then review the proposed Roadmap and IDs before committing the structure.',
            'Draft a quick plan for a mobile pilot. Keep it in chat.', 'Guide me through the scope of a new mobile project before proposing dates.', 'Plan a pilot in two phases. Compare release sequences, dependencies, risks, validation criteria and rollback options.'],
        pt: ['Planear um projeto', 'Escolha uma entrevista guiada ou um plano rápido. Prepare projeto, Fases, Marcos, Epics, Stories, Riscos e Entregáveis.',
            'Para um piloto móvel, acorde o público e o primeiro resultado mensurável. Aprove a pasta do projeto separadamente e reveja o Roadmap e as referências antes de criar a estrutura.',
            'Esboça um plano rápido para um piloto móvel. Mantém o plano na conversa.', 'Ajuda-me a definir o âmbito de um projeto móvel antes de propor datas.', 'Planeia um piloto em duas fases. Compara sequências de lançamento, dependências, riscos, validação e opções de reversão.']
    },
    meeting: {
        related: 'skills-control',
        en: ['Organise meeting notes', 'Extract commitments, risks, questions and requirements from notes you provide. Match them to existing records.',
            '“Friday, maybe” stays an open question. Approve only the agreed action. The agent returns its ID and leaves the date unset.',
            'Summarise these notes: export agreed, Friday suggested. Separate decisions and questions.', 'Meeting notes: Safari still clips, Ana could help. Check existing Bugs and propose updates without assigning anyone.', 'Compare these minutes with the backlog: monthly hours agreed, FTE deferred. Map each statement to an existing ID or a proposed change.'],
        pt: ['Organizar notas de reuniões', 'Extraia compromissos, riscos, dúvidas e requisitos das notas fornecidas e compare-os com os registos existentes.',
            '«Talvez sexta-feira» fica como dúvida. Aprove só a ação acordada. O agente devolve a referência e deixa a data por preencher.',
            'Resume estas notas: exportação acordada, sexta sugerida. Separa decisões de dúvidas.', 'Notas: a janela no Safari continua cortada, a Ana talvez ajude. Procura Bugs e propõe alterações sem atribuir trabalho.', 'Compara a ata com o backlog: horas mensais aprovadas, FTE adiado. Liga cada afirmação a uma referência ou alteração proposta.']
    },
    health: {
        related: 'views-dashboard', readOnly: true,
        en: ['Check project health', 'Identify delays, weak requirements, stale work, unresolved decisions and risks to delivery.',
            'An untouched item may be parked. Check evidence and downstream impact before asking the owner to act. The diagnosis lists proposed remedies without editing the board.',
            'What needs attention in this project?', 'Audit open work untouched for 10 days. Distinguish planned deferrals from likely problems.', 'Why are we late? Trace dependencies across the portfolio, rank three interventions and identify missing evidence.'],
        pt: ['Avaliar a saúde do projeto', 'Detete atrasos, requisitos frágeis, trabalho parado, decisões pendentes e riscos de entrega.',
            'Um item sem alterações pode estar adiado de propósito. Verifique os dados e o impacto antes de pedir uma ação. O diagnóstico propõe soluções e mantém o quadro intacto.',
            'O que precisa de atenção neste projeto?', 'Analisa trabalho aberto sem alterações há 10 dias. Distingue adiamentos planeados de possíveis problemas.', 'Porque estamos atrasados? Segue as dependências no portfólio, ordena três intervenções e identifica os dados em falta.']
    },
    prioritize: {
        related: 'agile-backlog',
        en: ['Prioritise the backlog', 'Compare value, effort, delay and dependencies. Choose a cutoff and see what gets deferred.',
            'A mandatory export needs prior validation. Review the prerequisite first. The ranking stays in chat unless you approve specific priority changes. No Sprint is assigned.',
            'Which three backlog items should we do first and why?', 'Classify the backlog with MoSCoW for a pilot and explain the consequences of deferral.', 'Compare RICE and WSJF for our top candidates. Show missing inputs, dependency overrides and which item falls below the cutoff.'],
        pt: ['Priorizar o backlog', 'Compare valor, esforço, custo do atraso e dependências. Escolha um limite e veja o que fica de fora.',
            'Uma exportação obrigatória exige validação prévia. Reveja primeiro esse requisito. A ordem fica na conversa até aprovar prioridades concretas. Não há atribuição de Sprint.',
            'Quais são os três itens do backlog que devemos fazer primeiro e porquê?', 'Classifica o backlog com MoSCoW para um piloto e explica as consequências dos adiamentos.', 'Compara RICE e WSJF para os principais candidatos. Mostra dados em falta, dependências e o primeiro item excluído.']
    },
    refine: {
        related: 'wi-acceptance',
        en: ['Refine a requirement', 'Before planning, check user value, scope, testable criteria, estimates, dependencies and child Tasks.',
            'TOS-US-202 mentions both hours and FTE. Decide which measure belongs in the first version. Review four existing Tasks and the estimate before approving edits. Acceptance remains a separate decision.',
            'Review TOS-US-202 for missing decisions. Do not edit anything.', 'Propose observable acceptance criteria and edge cases for TOS-US-202.', 'Review backlog readiness, flag duplicates and dependencies, and propose independently testable slices for oversized Stories.'],
        pt: ['Refinar um requisito', 'Antes de planear, verifique valor, âmbito, critérios testáveis, estimativas, dependências e Tasks filhas.',
            'A TOS-US-202 menciona horas e FTE. Decida qual a medida da primeira versão. Reveja as quatro Tasks e a estimativa antes de aprovar as edições. A aceitação é uma decisão separada.',
            'Analisa a TOS-US-202 e identifica decisões em falta. Não alteres nada.', 'Propõe critérios de aceitação observáveis e casos limite para a TOS-US-202.', 'Avalia a preparação do backlog, assinala duplicados e dependências e propõe divisões testáveis para Stories demasiado grandes.']
    },
    'sprint-plan': {
        related: 'plan-sprints',
        en: ['Plan a Sprint', 'Balance the Sprint Goal, previous delivery, availability, interruptions and dependencies.',
            'A holiday reduces availability. Compare three options, approve a smaller scope and verify the planned Sprint. Starting it needs a separate choice.',
            'What is ready for our next Sprint?', 'Draft a two-week Sprint allowing for one day off. List missing availability data.', 'Compare conservative, recommended and ambitious Sprint plans. Show carry-over, concentration of work, Phase conflicts and the first cut.'],
        pt: ['Preparar um Sprint', 'Concilie o objetivo do Sprint com entregas anteriores, disponibilidade, imprevistos e dependências.',
            'Um feriado reduz a disponibilidade. Compare três opções, aprove um âmbito menor e verifique o Sprint planeado. Iniciá-lo exige uma escolha separada.',
            'O que está pronto para o próximo Sprint?', 'Propõe um Sprint de duas semanas com um dia de folga. Indica os dados de disponibilidade em falta.', 'Compara planos de Sprint conservador, recomendado e ambicioso. Mostra trabalho transitado, concentração, conflitos de Fase e o primeiro corte.']
    },
    daily: {
        related: 'plan-day',
        en: ['Organise your day', 'Choose three personal priorities, prepare a short standup and propose time blocks for Tasks.',
            'TOS-TK-394 depends on TOS-TK-395. Check the measurement first. Approve only available slots in the Day Planner. A finished time block never completes a Task.',
            'Good morning, organise my day. Suggest three priorities.', 'Prepare a one-minute standup with changes since the last working day and people I could unblock.', 'Propose a schedule across my projects from 09:00 to 16:00. Protect lunch and existing blocks and list work that does not fit.'],
        pt: ['Organizar o dia', 'Escolha três prioridades pessoais, prepare uma reunião diária breve e proponha blocos para Tasks.',
            'A TOS-TK-394 depende da TOS-TK-395. Verifique primeiro a medição. Aprove apenas horários livres no Planeador. O fim do bloco nunca conclui a Task.',
            'Bom dia, organiza o meu dia. Sugere três prioridades.', 'Prepara um ponto diário de um minuto com alterações desde o último dia útil e pessoas que posso desbloquear.', 'Propõe uma agenda entre as 09:00 e as 16:00 em todos os projetos. Reserva o almoço, respeita blocos existentes e indica o que fica de fora.']
    },
    'sprint-review': {
        related: 'agile-review',
        en: ['Review a Sprint', 'Compare the initial commitment, changes and delivery. Prepare retrospective notes and follow-up actions.',
            'A Story can earn development credit while awaiting acceptance. Review both lists, approve the closure and confirm any retrospective actions separately.',
            'What carried over from the last Sprint?', 'Draft our Sprint review and separate functional acceptance from development work.', 'Compare three retrospectives. Separate observed patterns from hypotheses and propose one measurable experiment for the next Sprint.'],
        pt: ['Rever um Sprint', 'Compare o compromisso inicial, as alterações e a entrega. Prepare a retrospetiva e as ações de acompanhamento.',
            'Uma Story pode contar para o desenvolvimento e aguardar aceitação. Reveja as duas listas, aprove o fecho e confirme as ações da retrospetiva separadamente.',
            'Que trabalho transitou do último Sprint?', 'Prepara a revisão do Sprint e distingue a aceitação funcional do trabalho de desenvolvimento.', 'Compara três retrospetivas. Separa padrões observados de hipóteses e propõe uma experiência mensurável para o próximo Sprint.']
    },
    control: {
        related: 'views-control',
        en: ['Manage risks and decisions', 'Review or record Risks, Decisions and Deliverables with owners, dates and Roadmap links.',
            'A Milestone stays at 99% pending a Deliverable. Ask the validator for evidence, then confirm the record and dates explicitly. A risk review cannot grant acceptance.',
            'Which Decisions need an answer?', 'Find Deliverables without validators and explain the impact on Milestones.', 'Identify emerging risks from repeated delays. Propose probability, impact, mitigation, contingency and a review date with evidence.'],
        pt: ['Gerir riscos e decisões', 'Reveja ou registe Riscos, Decisões e Entregáveis com responsáveis, datas e ligações ao Roadmap.',
            'Um Marco fica nos 99% por causa de um Entregável. Peça evidência ao validador e confirme explicitamente o registo e as datas. A revisão de riscos não concede aceitação.',
            'Que Decisões precisam de resposta?', 'Identifica Entregáveis sem validador e explica o impacto nos Marcos.', 'Procura riscos emergentes em atrasos repetidos. Propõe probabilidade, impacto, mitigação, contingência e data de revisão com evidências.']
    },
    report: {
        related: 'views-dashboard', readOnly: true,
        en: ['Prepare a status report', 'Adapt verified progress, historical activity, risks and decisions to your audience.',
            'A report starts before the first recorded observation. Expect a coverage warning and unknown values for missing data. Review the draft yourself before sending.',
            'Summarise this week for the team.', 'Draft a 200-word email for directors with decisions needed and delivery risks. Do not send it.', 'Report portfolio activity for October 2026. Separate period changes from current status, cite sources and list excluded projects.'],
        pt: ['Preparar um ponto de situação', 'Adapte o progresso verificado, a atividade histórica, os riscos e as decisões ao destinatário.',
            'O início do relatório antecede o primeiro registo. O agente indica a cobertura e os valores desconhecidos. Reveja o rascunho antes de o enviar.',
            'Resume esta semana para a equipa.', 'Redige um email de 200 palavras para a direção com decisões necessárias e riscos de entrega. Não envies.', 'Apresenta a atividade do portfólio em outubro de 2026. Separa alterações do período do estado atual, cita fontes e lista projetos excluídos.']
    },
    handoff: {
        related: 'wi-collab',
        en: ['Hand work to development', 'Prepare a read-only implementation brief. Later, compare implementation evidence with requirements and propose Task, checklist or PR updates.',
            'A PR covers two of three criteria. Keep the missing test open, approve appending the link and verify earlier links remain. The agent neither writes code nor signs off.',
            'Prepare a read-only developer brief for TOS-US-202.', 'Map each criterion of TOS-US-348 to Tasks and suggested manual tests.', 'Given a merged PR with no test results, explain what remains unverified and draft a validation script. Do not change any status.'],
        pt: ['Passar trabalho para desenvolvimento', 'Prepare instruções só de leitura. Mais tarde, compare a implementação com os requisitos e proponha atualizações de Tasks, listas ou PRs.',
            'Um PR cobre dois de três critérios. Mantenha o teste em falta aberto, aprove a adição da ligação e confirme que as anteriores continuam disponíveis. O agente não programa nem concede aceitação.',
            'Prepara instruções de desenvolvimento para a TOS-US-202 em modo só de leitura.', 'Liga cada critério da TOS-US-348 a Tasks e a testes manuais sugeridos.', 'Perante um PR integrado sem resultados de testes, explica o que falta verificar e prepara um guião de validação. Não mudes estados.']
    },
    release: {
        related: 'skills-control', readOnly: true,
        en: ['Check release readiness', 'Assess mandatory scope, defects, dependencies, acceptance and evidence before deciding whether to launch.',
            'A mandatory Deliverable is delivered but unaccepted. Expect No-Go until validation. Conditional Go requires an explicitly deferrable condition, owner and fallback. You decide whether to release.',
            'Are we ready to launch on Friday? Identify missing information.', 'Review the next Milestone for unaccepted Stories, critical Bugs and pending Deliverables.', 'Give a Go, Conditional Go or No-Go recommendation with evidence, owners, fallback and recheck dates. Do not deploy.'],
        pt: ['Verificar uma entrega', 'Avalie âmbito obrigatório, defeitos, dependências, aceitação e evidências antes de decidir o lançamento.',
            'Um Entregável obrigatório foi entregue e aguarda aceitação. A recomendação será No-Go até à validação. Conditional Go exige uma condição adiável, responsável e alternativa. A decisão é sua.',
            'Podemos lançar na sexta-feira? Identifica os dados em falta.', 'Revê o próximo Marco à procura de Stories sem aceitação, Bugs críticos e Entregáveis pendentes.', 'Recomenda Go, Conditional Go ou No-Go com evidências, responsáveis, alternativa e datas de revisão. Não publiques nada.']
    }
};

export function skillPages(language: 'en' | 'pt'): DocTopic[] {
    const pt = language === 'pt';
    return SKILL_SLUGS.map(slug => {
        const entry = catalog[slug];
        const [title, summary, example, ...prompts] = entry[language];
        const labels = pt ? ['Começar', 'Aprofundar', 'Pedido avançado'] : ['Start here', 'Explore further', 'Advanced prompt'];
        const mode = entry.readOnly ? (pt ? 'Só leitura' : 'Read only') : (pt ? 'Consulta e alterações a pedido' : 'Queries and requested changes');
        return {
            id: `skills-${slug}`, title, summary,
            blocks: [
                { kind: 'p', text: `\`teamos-${slug}\` · **${mode}**` },
                { kind: 'p', text: pt ? 'Cole um pedido no agente aberto na pasta do projeto. Substitua as referências TOS pelas do seu projeto.' : 'Paste a prompt into the agent opened in your project folder. Replace TOS references with your own IDs.' },
                ...prompts.map((text, i) => ({ kind: 'prompt' as const, label: labels[i], text })),
                { kind: 'h', text: pt ? 'Exemplo de resultado' : 'Example outcome' },
                { kind: 'p', text: example },
                { kind: 'callout', tone: 'note', text: entry.readOnly
                    ? (pt ? 'O resultado fica na conversa. Esta skill não grava alterações nem envia mensagens.' : 'The result stays in chat. This skill does not save changes or send messages.')
                    : (pt ? 'Pode pedir só uma análise. Para alterar dados, reveja o projeto, as referências e os efeitos da proposta. Após a gravação, confirme o resultado no histórico.' : 'You can ask for advice only. For edits, review the project, IDs and effects of the proposal. Check the result in history after saving.') }
            ],
            related: ['skills-reference', entry.related, 'skills-how-it-works']
        };
    });
}
