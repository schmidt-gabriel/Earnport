# Conta bancária (Pessoa Física)

Aprovado em 22/12/2026.

**Por quê:** ver o que entra, o que sai e para onde vai, importando o extrato do banco.

**O que faz** (`/pf/conta`)
- Importa o CSV (`Data;Hora;Descricao;Valor;Saldo`), por mês ou por ano. Recusa arquivo cujo saldo
  não fecha. O banco exporta os últimos 90 dias: o arquivo substitui só o período que cobre, sem
  duplicar e mantendo as correções. Dias faltando entre dois extratos geram um aviso.
- Mostra saldo, entradas, saídas e investido, categorias corrigíveis por nome ou só para um
  lançamento, e os 10 maiores destinos.
- Compara o saldo atual, informado à mão, com o do extrato.
- Liga cada pagamento de fatura à fatura importada no Cartão e mostra se o valor confere.
- Compara o que entrou da empresa com a Distribuição de Lucros do CNPJ, sem alterar nada lá.
- Compara as compras e os rendimentos da corretora com o que está em Renda fixa e FIIs, só leitura.
- Em página própria no grupo Investimentos (`/pf/conta-investimento`), importa o XLSX da corretora, confere cada transferência com a conta e mostra para onde foi o
  dinheiro. Não cadastra nada em Renda fixa ou FIIs.
- Transferência para a conta investimento e entre contas próprias ficam fora de entradas e saídas.
- Pix devolvido abate do lado que ele desfaz.

**Fora do escopo:** outros formatos de extrato, comparar transferências com as aplicações cadastradas.

**Abordagens**
1. **Página própria (escolhida):** o mês é o do lançamento, enquanto no Cartão é o da fatura.
2. Juntar com o Cartão: uma tela só, mas os dois meses se misturam e a fatura contaria duas vezes.

**Restrições:** coleções com sufixo `_invest`, migração só aditiva, textos curtos.
