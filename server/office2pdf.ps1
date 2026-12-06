# Word / Excel -> PDF with the installed Microsoft Office. Called by convert.js. ASCII only.
# The source is opened read-only, macros are off, and changes below live only in memory.
param([string]$In, [string]$Out, [string]$Kind)
$ErrorActionPreference = 'Stop'
$app = $null; $doc = $null
$no = [Type]::Missing

function Expand-Row($row) {
  # grow a row to fit its text, never shrink it
  if ($row.Hidden) { return }
  $old = $row.RowHeight
  [void]$row.AutoFit()
  if ($row.RowHeight -lt $old) { $row.RowHeight = [double]$old }
}

function Repair-Sheet($ws) {
  $used = $ws.UsedRange
  if ($used.Cells.CountLarge -gt 6000) { return }
  $grow = @{}
  $merged = @{}
  foreach ($c in $used.Cells) {
    if ($null -eq $c.Value2) { continue }
    if ($c.EntireColumn.Hidden -or $c.EntireRow.Hidden) { continue }
    $isText = $c.Value2 -is [string]
    if ($c.MergeCells) {
      if ($isText) { $merged[$c.MergeArea.Address()] = 1 }
      continue
    }
    # number too wide for its column is printed as ####
    if (-not $isText) {
      if ($c.Text -match '^#+$') {
        $w = $c.ColumnWidth
        [void]$c.EntireColumn.AutoFit()
        if ($c.ColumnWidth -lt $w) { $c.ColumnWidth = [double]$w }
      }
      continue
    }
    if ($c.WrapText) { $grow[$c.Row] = 1; continue }
    # long text hidden behind a filled neighbour
    $size = 11; if ($c.Font.Size -is [double]) { $size = $c.Font.Size }
    $need = 0; foreach ($ch in $c.Value2.ToCharArray()) { if ([int]$ch -ge 0x2E80) { $need += 2 } else { $need += 1.05 } }
    if ($need * $size / 11 -gt $c.ColumnWidth) {
      $right = $c.Offset(0, 1)
      $left = $null; if ($c.Column -gt 1) { $left = $c.Offset(0, -1) }
      $general = $c.HorizontalAlignment -eq 1 -or $c.HorizontalAlignment -eq -4131
      if ($null -ne $right.Value2 -or $right.MergeCells -or (-not $general -and $left -and $null -ne $left.Value2)) { $c.WrapText = $true; $grow[$c.Row] = 1 }
    }
  }
  foreach ($r in $grow.Keys) { Expand-Row $ws.Rows.Item($r) }
  # Excel cannot auto-fit merged cells: measure with one column as wide as the whole merged area
  foreach ($a in $merged.Keys) {
    $area = $ws.Range($a)
    if ($area.Rows.Count -ne 1) { continue }
    $first = $area.Cells.Item(1, 1)
    $row = $ws.Rows.Item($first.Row)
    # the width of a merged cell itself is not a number, so ask the column
    $column = $ws.Columns.Item($first.Column)
    $old = $row.RowHeight; $w = $column.ColumnWidth; $sum = 0
    foreach ($col in $area.Columns) { $sum += $col.ColumnWidth + 0.7 }
    $area.UnMerge()
    $column.ColumnWidth = [double][Math]::Min(250, $sum)
    $first.WrapText = $true
    [void]$row.AutoFit()
    $h = $row.RowHeight
    $column.ColumnWidth = [double]$w
    $area.Merge()
    $row.RowHeight = [double][Math]::Min(409, [Math]::Max([double]$old, [double]$h))
  }
}

try {
  if ($Kind -eq 'word') {
    $app = New-Object -ComObject Word.Application
    $app.Visible = $false
    $app.DisplayAlerts = 0
    $app.AutomationSecurity = 3
    # a dummy password makes a protected file fail instead of showing a dialog
    $doc = $app.Documents.Open($In, $false, $true, $false, 'x')
    # 17 = PDF, 0 = print quality, 0 = all pages, 0 = content without review marks
    $doc.ExportAsFixedFormat($Out, 17, $false, 0, 0, 1, 1, 0)
  } else {
    $app = New-Object -ComObject Excel.Application
    $app.Visible = $false
    $app.DisplayAlerts = $false
    $app.AskToUpdateLinks = $false
    $app.AutomationSecurity = 3
    $app.EnableEvents = $false
    $doc = $app.Workbooks.Open($In, 0, $true, $no, 'x')
    foreach ($ws in $doc.Worksheets) {
      if ($ws.Visible -ne -1) { continue }
      if ($ws.ProtectContents) { try { $ws.Unprotect('') } catch { } }
      try { Repair-Sheet $ws } catch { }
      try {
        $p = $ws.PageSetup
        $p.PrintArea = ''
        # wider than a portrait A4 page: turn the page
        if ($ws.UsedRange.Width -gt 560) { $p.Orientation = 2 }
        $p.Zoom = $false
        $p.FitToPagesWide = 1
        $p.FitToPagesTall = $false
      } catch { }
    }
    $doc.ExportAsFixedFormat(0, $Out, 0, $true, $true)
  }
  exit 0
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
} finally {
  if ($doc) { try { if ($Kind -eq 'word') { $doc.Close(0) } else { $doc.Close($false) } } catch { } }
  if ($app) { try { $app.Quit() } catch { }; [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($app) }
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}
