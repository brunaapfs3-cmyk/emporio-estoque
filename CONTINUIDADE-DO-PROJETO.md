# Continuidade do Empório Bikes e Motos

Este documento permite continuar o desenvolvimento em outra conta do ChatGPT ou com outro assistente sem depender do histórico desta conversa.

## 1. Projeto e endereços

- Repositório GitHub: https://github.com/brunaapfs3-cmyk/emporio-estoque
- Aplicação publicada: https://brunaapfs3-cmyk.github.io/emporio-estoque/
- Projeto Supabase: ref `ryfkrigdktvjmanhibim`
- Painel Supabase: https://supabase.com/dashboard/project/ryfkrigdktvjmanhibim
- Aplicação: sistema web responsivo, hospedado no GitHub Pages, com Supabase Auth, Database e Storage.
- O repositório guarda o código-fonte. Os cadastros, vendas, compras, O.S., caixa e imagens ficam no Supabase, não apenas no GitHub.

## 2. Prompt para continuar em outra conta

Copie e cole o texto abaixo em uma nova conversa:

> Você será o assistente técnico responsável por continuar o desenvolvimento do sistema **Empório Bikes e Motos**. Antes de alterar qualquer coisa, leia este documento e examine o repositório GitHub https://github.com/brunaapfs3-cmyk/emporio-estoque, principalmente app.js, index.html, sw.js, supabase-config.js e os arquivos SQL.
>
> A aplicação publicada é https://brunaapfs3-cmyk.github.io/emporio-estoque/ e usa o projeto Supabase de referência ryfkrigdktvjmanhibim.
>
> A usuária não é programadora. Explique em português do Brasil, com instruções curtas, uma ação por vez. Evite pedir que ela repita informações já documentadas. Sempre que possível, faça as alterações diretamente no repositório conectado. Antes de editar, leia a versão atual do arquivo; preserve funcionalidades e dados existentes. Nunca substitua arquivos inteiros por versões simplificadas sem comparar o conteúdo atual.
>
> O objetivo é um sistema gratuito, simples, profissional e mobile-first para uma oficina/loja de motos e bicicletas. Leomar trabalha sozinho e precisa de operação rápida pelo celular. A câmera deve servir para fotografar produtos e ler códigos de barras.
>
> Funcionalidades existentes ou iniciadas: autenticação; cadastro/edição de produtos; fotos no Supabase Storage (bucket emporio-produtos) com compressão no navegador; leitura de código de barras na venda e no cadastro; formação de preço por acréscimo percentual sobre o custo; clientes e fornecedores; compras e importação de XML; vendas e pagamentos; ordens de serviço; estoque e movimentações; caixa e relatório diário; produtos ativos/inativos; layout responsivo.
>
> Regras importantes:
> 1. Não apagar dados, não executar SQL destrutivo e não alterar estoque/caixa real para testes.
> 2. Produtos inativos devem ficar fora das seleções normais de venda e novas operações, preservando histórico. Excluir somente se não houver vínculo histórico; caso contrário, orientar a inativar.
> 3. Ao remover peça de O.S. aberta, a quantidade removida deve retornar ao estoque; ao adicionar, deve baixar; ao alterar quantidade, ajustar somente a diferença. Preservar recebimentos e recalcular totais.
> 4. Conferir regras de estoque, custo médio, caixa, mão de obra versus peças, despesas, sangrias e suprimentos.
> 5. Preço sugerido é custo + percentual de acréscimo, não margem líquida. Permitir edição manual.
> 6. Códigos de barras precisam ser lidos pela câmera do celular. Se um código for lido e não existir, exibir aviso claro. Não confundir câmera aberta com leitura concluída.
> 7. Nunca afirmar que algo está pronto só porque o commit foi enviado ou o SQL executou. Diferenciar código atualizado, SQL executado e teste real concluído.
> 8. Não colocar chaves secretas, senhas ou tokens no GitHub. Não pedir para a usuária publicar credenciais.
> 9. Antes de alterações no banco, verificar schema e políticas atuais. Fazer backup antes de mudanças estruturais.
>
> Trabalhe de forma incremental, valide sintaxe, atualize cache/service worker quando necessário e informe o que foi alterado e o que ainda precisa ser testado.

## 3. Estrutura e dados técnicos conhecidos

Tabelas já identificadas no projeto:
- emporio_customers
- emporio_members
- emporio_movements
- emporio_products
- emporio_purchase_items
- emporio_purchases
- emporio_sale_items
- emporio_sales
- emporio_service_orders
- emporio_service_order_items
- emporio_suppliers
- tabelas adicionais relacionadas a caixa e pagamentos.

Rotinas já identificadas:
- create_service_order
- finalize_purchase
- finalize_sale
- register_movement
- emporio_update_service_order_items
- emporio_finalize_sale (RPC observada no código)

A lista acima é o inventário conhecido pelas conversas; confirmar o schema real no Supabase antes de qualquer migração.

## 4. Estado recente do código em 09/12/2026

Commits recentes conhecidos:
- Scanner e mensagens de código de barras: app.js commit 4f5a0850a9969544dab7e0beec53892066cd2a07
- Atualização de HTML do scanner: index.html commit 6c306a22ac880d88a69cea9cdba1d5262cd5b395
- Cache do scanner: sw.js commit 4ed91e7fec73c91b7261af26f83b59de1c230958

Outras melhorias recentes:
- Fotos de produtos e Storage: SQL supabase-fotos-produtos.sql executado no Supabase com sucesso pela usuária.
- Compressão automática de fotos e miniaturas limitadas.
- Formação de preço por percentual no cadastro.
- Lista de produtos inativos, reativação e tentativa de exclusão protegida por vínculos do banco.
- Ajustes visuais e responsividade para celular.
- Cache do service worker atualizado em commits sucessivos.

**Atenção:** a leitura de código de barras ainda não está validada. A usuária relatou que a câmera abre e fecha quando mostra o código. Investigar callback, erro de leitura e feedback; testar com códigos EAN/UPC conhecidos e com produto inexistente, sem lançar venda real.

## 5. Testes pendentes obrigatórios

- [ ] Cadastrar produto de teste, anexar foto, confirmar compressão e imagem no Storage.
- [ ] Ler código de barras no celular; confirmar que preenche código ou adiciona item; testar código inexistente e aviso explícito.
- [ ] Inativar produto e confirmar que some das novas seleções, mantendo histórico.
- [ ] Reativar produto.
- [ ] Tentar excluir produto sem vínculos e com histórico; confirmar bloqueio seguro quando houver vínculos.
- [ ] Em O.S. aberta, remover peça e confirmar retorno ao estoque; adicionar peça e conferir baixa; mudar quantidade e conferir diferença.
- [ ] Conferir totais e recebimentos da O.S. após edição.
- [ ] Conferir caixa diário, separação de peças/mão de obra, despesas, sangrias e suprimentos.
- [ ] Testar venda, pagamentos e atualização de estoque.
- [ ] Confirmar acesso do segundo usuário.

Use registros de teste claramente identificados e remova-os somente depois de confirmar que não deixaram vínculos ou movimentos. Não usar produtos/vendas reais para simular.

## 6. Backup e transferência para outra conta

**Código-fonte**
1. Abra o repositório GitHub acima.
2. Use Code > Download ZIP para baixar uma cópia do código.
3. Para outra conta GitHub, compartilhe o repositório como colaborador ou transfira a propriedade pelo GitHub. Não é necessário copiar o código manualmente se o novo usuário tiver acesso ao mesmo repositório.
4. Não torne o repositório público se houver qualquer credencial ou dado privado no histórico. Verifique supabase-config.js: a chave anon/public pode estar no front-end, mas nunca deve haver service_role ou senha.

**Banco e arquivos**
1. O banco Supabase é independente do repositório. Para preservar dados, faça backup/exportação do banco no painel Supabase antes de migrar ou alterar o projeto.
2. Faça backup também dos objetos do Storage, especialmente bucket emporio-produtos. Exportar somente o SQL não salva as imagens.
3. Preserve as políticas RLS, funções, triggers, views, buckets e configurações de autenticação.
4. Para outra conta Supabase, conceda acesso ao projeto existente quando possível. Se criar outro projeto, será necessário migrar schema, dados, Storage e configurar novas credenciais no app.
5. Nunca compartilhe senha pessoal, token de acesso, service_role key ou arquivo com segredos em uma conversa pública. Convide a nova conta com permissões apropriadas.

## 7. Cuidados de continuidade

- A fonte oficial do código é o branch padrão deste repositório.
- A fonte dos dados operacionais é o projeto Supabase existente.
- Não recriar o banco do zero.
- Não trocar o projeto Supabase nem sobrescrever supabase-config.js sem plano de migração.
- Sempre atualizar a versão do app/cache quando alterar arquivos front-end.
- Confirmar publicação do GitHub Pages e testar no navegador/celular antes de declarar concluído.
