Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$iconDir = Join-Path $root "icons"
New-Item -ItemType Directory -Force -Path $iconDir | Out-Null

function New-RoundedRectPath($x, $y, $w, $h, $r) {
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-ShieldPath($size) {
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $points = @(
    [System.Drawing.PointF]::new($size * 0.50, $size * 0.39),
    [System.Drawing.PointF]::new($size * 0.72, $size * 0.48),
    [System.Drawing.PointF]::new($size * 0.72, $size * 0.62),
    [System.Drawing.PointF]::new($size * 0.68, $size * 0.78),
    [System.Drawing.PointF]::new($size * 0.50, $size * 0.90),
    [System.Drawing.PointF]::new($size * 0.32, $size * 0.78),
    [System.Drawing.PointF]::new($size * 0.28, $size * 0.62),
    [System.Drawing.PointF]::new($size * 0.28, $size * 0.48)
  )
  $path.AddPolygon($points)
  return $path
}

function Draw-Icon($size) {
  $bitmap = [System.Drawing.Bitmap]::new($size, $size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.Clear([System.Drawing.Color]::Transparent)

  $rect = [System.Drawing.RectangleF]::new(0, 0, $size, $size)
  $bgPath = New-RoundedRectPath 0 0 $size $size ($size * 0.22)
  $bgBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    $rect,
    [System.Drawing.Color]::FromArgb(255, 91, 140, 255),
    [System.Drawing.Color]::FromArgb(255, 37, 99, 235),
    135
  )
  $graphics.FillPath($bgBrush, $bgPath)

  $arcPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(225, 219, 234, 254), [Math]::Max(1.8, $size * 0.078))
  $arcPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $arcPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $graphics.DrawArc($arcPen, $size * 0.22, $size * 0.20, $size * 0.58, $size * 0.58, 205, 245)

  $tickPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(230, 219, 234, 254), [Math]::Max(1.6, $size * 0.07))
  $tickPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $tickPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $graphics.DrawLine($tickPen, $size * 0.70, $size * 0.61, $size * 0.55, $size * 0.61)
  $graphics.DrawLine($tickPen, $size * 0.70, $size * 0.61, $size * 0.68, $size * 0.44)

  $dotBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(245, 255, 255, 255))
  $graphics.FillEllipse($dotBrush, $size * 0.30, $size * 0.30, $size * 0.08, $size * 0.08)

  $shieldPath = New-ShieldPath $size
  $shieldBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
    $rect,
    [System.Drawing.Color]::White,
    [System.Drawing.Color]::FromArgb(255, 219, 234, 254),
    90
  )
  $graphics.FillPath($shieldBrush, $shieldPath)

  $checkPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255, 37, 99, 235), [Math]::Max(1.8, $size * 0.066))
  $checkPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $checkPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $checkPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $graphics.DrawLines($checkPen, @(
    [System.Drawing.PointF]::new($size * 0.42, $size * 0.62),
    [System.Drawing.PointF]::new($size * 0.49, $size * 0.69),
    [System.Drawing.PointF]::new($size * 0.63, $size * 0.53)
  ))

  $outPath = Join-Path $iconDir "icon-$size.png"
  $bitmap.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)

  $graphics.Dispose()
  $bitmap.Dispose()
}

foreach ($size in @(16, 32, 48, 128)) {
  Draw-Icon $size
}
