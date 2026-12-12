# Dört Remaks projesini ve "Remaks Ortak" klasörünü başka bilgisayarda geliştirmek için zip'ler.
# Kullanım (masaüstünde):  powershell -ExecutionPolicy Bypass -File "Remaks Ortak\paketle.ps1"
# API anahtarları, veritabanları, müşteri verisi, node_modules ve derleme çıktıları pakete girmez (bkz. DEVIR.md bölüm 4).
param(
  [string]$Hedef = ''
)
$ErrorActionPreference = 'Stop'

$ortak = $PSScriptRoot
$kok = Split-Path $ortak -Parent
if (-not $Hedef) {
  $Hedef = Join-Path ([Environment]::GetFolderPath('Desktop')) ("Remaks-Projeleri-{0}.zip" -f (Get-Date -Format 'yyyy-MM-dd'))
}

# Klasör adı -> hafıza alt klasörü
$projeler = [ordered]@{
  'Remaks Sipariş'     = 'siparis'
  'Remaks Fiyat Takip' = 'fiyat'
  'Maaliyet Hesaplama' = 'maliyet'
  'Remaks E-Ticaret'   = 'eticaret'
}

$gecici = Join-Path $env:TEMP ("remaks-paket-" + [guid]::NewGuid().ToString('N'))
$paket = Join-Path $gecici 'Remaks Projeleri'
New-Item -ItemType Directory -Force $paket | Out-Null

try {
  foreach ($ad in $projeler.Keys) {
    $kaynak = Join-Path $kok $ad
    if (-not (Test-Path $kaynak)) { Write-Host "Atlandı (yok): $ad"; continue }
    $haric = @(
      'data', '.data', 'dist', 'web\dist', '.next', 'Maaliyet Eski Veri Karmaşası'
    ) | ForEach-Object { Join-Path $kaynak $_ }
    Write-Host "Kopyalanıyor: $ad"
    robocopy $kaynak (Join-Path $paket $ad) /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP `
      /XD $haric node_modules .next `
      /XF .env .env.local settings.local.json tsconfig.tsbuildinfo ILK_GIRIS_BILGILERI.txt credentials.json '*.db' '*.db-shm' '*.db-wal' '~$*' | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Kopyalama başarısız: $ad (robocopy $LASTEXITCODE)" }

    # Önceki Claude Code oturumlarının hafıza notları
    $anahtar = ($kaynak -replace '[^A-Za-z0-9]', '-')
    $hafiza = Join-Path $env:USERPROFILE ".claude\projects\$anahtar\memory"
    if (Test-Path $hafiza) {
      $hedefHafiza = Join-Path $paket ("hafiza\" + $projeler[$ad])
      New-Item -ItemType Directory -Force $hedefHafiza | Out-Null
      Copy-Item (Join-Path $hafiza '*.md') $hedefHafiza
    }
  }

  robocopy $ortak (Join-Path $paket 'Remaks Ortak') /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Kopyalama başarısız: Remaks Ortak" }
  Copy-Item (Join-Path $ortak 'DEVIR.md') (Join-Path $paket 'CLAUDE.md')

  # Gizli dosya kaçtı mı? Son bir kontrol.
  $kacak = Get-ChildItem $paket -Recurse -Force -File | Where-Object {
    $_.Name -in @('credentials.json', '.env', '.env.local', 'ILK_GIRIS_BILGILERI.txt') -or $_.Extension -eq '.db'
  }
  if ($kacak) { throw ("Pakete girmemesi gereken dosya bulundu: " + ($kacak.FullName -join ', ')) }

  if (Test-Path $Hedef) { Remove-Item $Hedef -Force }
  # ZipFile.CreateFromDirectory Windows PowerShell 5.1'de yolları ters eğik çizgiyle yazıyor; başka araçlar
  # bunu klasör saymıyor. Bu yüzden her dosya "/" ayraçlı adla, UTF-8 olarak tek tek eklenir.
  Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
  # TEMP kısa adla (ADMINI~1) gelebilir, dosya yolları uzun adla; göreli yol paket klasörünün adından bulunur.
  $isaret = "\" + (Split-Path $paket -Leaf) + "\"
  $akis = [IO.File]::Open($Hedef, [IO.FileMode]::CreateNew)
  $zip = New-Object IO.Compression.ZipArchive($akis, [IO.Compression.ZipArchiveMode]::Create, $false, [Text.Encoding]::UTF8)
  try {
    foreach ($dosya in Get-ChildItem $paket -Recurse -File -Force) {
      $girdi = $dosya.FullName.Substring($dosya.FullName.IndexOf($isaret) + 1).Replace([char]92, [char]47)
      [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $dosya.FullName, $girdi, [IO.Compression.CompressionLevel]::Optimal)
    }
  }
  finally {
    $zip.Dispose()
    $akis.Dispose()
  }

  $boyut = [math]::Round((Get-Item $Hedef).Length / 1MB, 1)
  $adet = (Get-ChildItem $paket -Recurse -File -Force).Count
  Write-Host ""
  Write-Host "Hazır: $Hedef ($boyut MB, $adet dosya)"
}
finally {
  Remove-Item $gecici -Recurse -Force -ErrorAction SilentlyContinue
}
