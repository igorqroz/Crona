<#
.SYNOPSIS
    Faz uma cópia de segurança (backup) do banco do Crona com o pg_dump.

.DESCRIPTION
    Só LÊ o banco. Gera um arquivo .dump no formato próprio do PostgreSQL (-Fc), que é
    compactado e é restaurado com o pg_restore.

    Os arquivos ficam FORA do repositório (que é público), em <sua pasta>\Crona-backups.
    Guia completo: docs/backup-e-recuperacao.md

.EXAMPLE
    .\scripts\backup-banco.ps1
    Copia o banco local (desenvolvimento).

.EXAMPLE
    .\scripts\backup-banco.ps1 -Servidor ep-exemplo.us-east-1.aws.neon.tech -Banco neondb -Usuario neondb_owner
    Copia a produção (Neon). O pg_dump pede a senha na hora; ela não fica salva em lugar nenhum.
#>
param(
    [string]$Servidor = 'localhost',
    [int]$Porta = 5432,
    [string]$Banco = 'crona',
    [string]$Usuario = 'crona',
    [string]$Pasta = (Join-Path $HOME 'Crona-backups'),
    [string]$PastaDoPostgres = 'C:\Program Files\PostgreSQL\18\bin'
)

$ErrorActionPreference = 'Stop'

$pgDump = Join-Path $PastaDoPostgres 'pg_dump.exe'
$pgRestore = Join-Path $PastaDoPostgres 'pg_restore.exe'
if (-not (Test-Path $pgDump)) {
    throw "Não encontrei o pg_dump em '$PastaDoPostgres'. Informe a pasta com -PastaDoPostgres."
}

$local = $Servidor -in @('localhost', '127.0.0.1', '::1')

# O endereço "-pooler" do Neon divide conexões entre vários clientes; o pg_dump precisa de uma direta.
if ($Servidor -like '*-pooler*') {
    throw "Use o endereço DIRETO do Neon (sem '-pooler'): em Connect, desligue 'Connection pooling'."
}

New-Item -ItemType Directory -Force $Pasta | Out-Null
$origem = if ($local) { 'local' } else { 'remoto' }
$arquivo = Join-Path $Pasta ("crona-{0}-{1}-{2}.dump" -f $origem, $Banco, (Get-Date -Format 'yyyyMMdd-HHmmss'))

$senhaAntes = $env:PGPASSWORD
$sslAntes = $env:PGSSLMODE
try {
    if ($local) {
        # Senha de desenvolvimento (a mesma de scripts/criar-banco-local.sql).
        if (-not $env:PGPASSWORD) { $env:PGPASSWORD = 'crona_dev' }
    }
    else {
        # Fora da sua máquina a conexão tem que ser criptografada.
        $env:PGSSLMODE = 'require'
    }

    & $pgDump -h $Servidor -p $Porta -U $Usuario -d $Banco -Fc -f $arquivo
    if ($LASTEXITCODE -ne 0) {
        # Um arquivo pela metade parece um backup e não é: melhor não deixar.
        if (Test-Path $arquivo) { Remove-Item $arquivo -Confirm:$false }
        throw "O backup falhou (pg_dump saiu com o código $LASTEXITCODE)."
    }
}
finally {
    $env:PGPASSWORD = $senhaAntes
    $env:PGSSLMODE = $sslAntes
}

# Confere se o arquivo abre e se tem os dados das tabelas.
$indice = & $pgRestore --list $arquivo
if ($LASTEXITCODE -ne 0) { throw "O arquivo foi criado, mas o pg_restore não conseguiu lê-lo: $arquivo" }
$tabelas = @($indice | Where-Object { $_ -match ' TABLE DATA ' }).Count

Write-Host ""
Write-Host "Backup pronto: $arquivo"
Write-Host ("Tamanho: {0:N1} KB | tabelas com dados: {1}" -f ((Get-Item $arquivo).Length / 1KB), $tabelas)
Write-Host "Para ter certeza de que ele restaura:"
Write-Host "  .\scripts\ensaiar-restauracao.ps1 -Arquivo `"$arquivo`""
