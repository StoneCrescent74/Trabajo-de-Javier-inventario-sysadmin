$ErrorActionPreference = 'Stop'
$pc = Get-CimInstance Win32_ComputerSystem
$os = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$bios = Get-CimInstance Win32_BIOS
$gpu = Get-CimInstance Win32_VideoController | Select-Object -First 1
$physicalDisks = @(Get-CimInstance Win32_DiskDrive | Where-Object { $_.Size -gt 0 })
$disks = $physicalDisks | ForEach-Object { "$([math]::Round($_.Size / 1GB)) GB" }
$ip = Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred |
    Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' } |
    Select-Object -First 1 -ExpandProperty IPAddress
$asset = [ordered]@{
    nombre = [string]$pc.Name
    tipo = 'PC'
    marca = [string]$pc.Manufacturer
    modelo = [string]$pc.Model
    serie = [string]$bios.SerialNumber
    procesador = [string]$cpu.Name
    ram_gb = [math]::Round($pc.TotalPhysicalMemory / 1GB)
    gpu = [string]$gpu.Name
    almacenamiento = $disks -join ' + '
    sistema_operativo = [string]$os.Caption
    direccion_ip = [string]$ip
}
if ($physicalDisks.Count -gt 0) {
    $bytes = ($physicalDisks | Measure-Object -Property Size -Sum).Sum
    $asset['almacenamiento_total_gb'] = [math]::Round($bytes / 1000000000)
}
$file = "equipo-$(Get-Date -Format yyyyMMdd-HHmmss).json"
$asset | ConvertTo-Json | Out-File -Encoding utf8 -NoClobber -FilePath $file
Write-Output $file
