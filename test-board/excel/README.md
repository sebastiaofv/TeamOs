# US-26 · Importar Excel

Use um projeto descartável com sigla, permissões de escrita, workflows predefinidos e um membro selecionado. Use o [modelo vazio](TeamOS-import-template.xlsx) ou o [exemplo](TeamOS-import-example.xlsx). A ação **Importar Excel** junto aos separadores também oferece um modelo com dados do projeto. Evite partilhá-lo fora da equipa.

1. Abra uma cópia do exemplo. Confirme as cinco folhas, referências em texto, filtros e listas. Ordene **Work Items** por título e filtre para ocultar as Tasks. Guarde em `.xlsx` e selecione o ficheiro na aplicação.
2. Espere **8 elementos e 2 relações**: MVP e MVP pronto, 1 Epic, 1 Story, 1 Bug e 3 Tasks. US1 pertence a EP1; TK1 e TK2 pertencem a US1. Os três herdam a Phase e a Milestone do Epic. TK1 bloqueia TK2. US1 está relacionada com BG1, que já tem TK3. Não há Sprint nem Task extra.
3. Cancele. Confirme que nada foi criado. Volte a selecionar o exemplo, importe e abra um item pelo resultado. Feche e reabra o projeto. Verifique a operação e o autor na Timeline. Importe de novo com outro nome: reveja os avisos de duplicação e cancele para evitar cópias.
4. Num projeto vazio, remova TK3: a revisão propõe uma Task de execução para BG1 e exige reconhecimento. Marque BG1 como `Done`: a Task por terminar bloqueia a confirmação. Reponha TK3 com `Done`, confirme a aceitação funcional e verifique a autoria.
5. Teste erros em cópias: elimine US1, duplique uma `ref`, introduza um ciclo, uma data inválida ou uma folha Sprints. Confirme os diagnósticos e a ausência de gravação. Adicione uma linha com descrição multilinha e acentos. Experimente membros e tags desconhecidos e reveja as opções de criar, associar ou remover.
6. Descarregue o modelo do projeto. Escolha um pai existente, abra o ficheiro noutro projeto e confirme que a ligação requer revisão. Altere o projeto durante a revisão para obrigar a atualizar os resultados. Em caso de falha de escrita, repita a gravação do lote pendente e confirme que há uma única operação.
7. Na cópia de teste, selecione na Timeline o estado imediatamente anterior à importação. Confirme que o botão **Importar Excel** desaparece. Restaure esse estado e reabra o projeto: os elementos e as relações do lote devem desaparecer em conjunto.

Repita nas distribuições web e standalone. A ajuda de **Importar Excel** descreve todas as colunas. As referências locais valem apenas no livro atual. Os dados de exemplo são fictícios.
