# ============================================================================
# generate-icons.ps1  —  Arcade Edge PWA icon generator (dev tool, not shipped)
# ----------------------------------------------------------------------------
# Renders the Arcade Edge mark (twin angled light-bars forming an "A" chevron
# over a deep-space gradient) to the PNG sizes required by the web manifest:
#
#   icons/icon-192.png            (any purpose)
#   icons/icon-512.png            (any purpose)
#   icons/icon-maskable-512.png   (maskable — extra safe-zone padding)
#
# Run from the repo root:  pwsh tools/generate-icons.ps1
# Requires Windows PowerShell / pwsh with System.Drawing (GDI+).
# The committed PNGs are the source of truth; re-run only if the mark changes.
# ============================================================================

Add-Type -AssemblyName System.Drawing

function New-ArcadeIcon {
    param(
        [int]$Size,
        [string]$OutPath,
        [double]$Pad = 0.0   # extra fractional padding (maskable safe zone)
    )

    $bmp = New-Object System.Drawing.Bitmap($Size, $Size)
    $g   = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

    # --- background: vertical deep-space gradient --------------------------
    $rect = New-Object System.Drawing.Rectangle(0, 0, $Size, $Size)
    $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $rect,
        [System.Drawing.Color]::FromArgb(255, 10, 15, 30),
        [System.Drawing.Color]::FromArgb(255, 24, 16, 52),
        [System.Drawing.Drawing2D.LinearGradientMode]::Vertical)
    $g.FillRectangle($bg, $rect)
    $bg.Dispose()

    # --- faint horizon glow band low in the frame --------------------------
    $bandH = [int]($Size * 0.5)
    $bandY = [int]($Size * 0.55)
    $bandRect = New-Object System.Drawing.Rectangle(0, $bandY, $Size, $bandH)
    $band = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $bandRect,
        [System.Drawing.Color]::FromArgb(70, 63, 217, 255),
        [System.Drawing.Color]::FromArgb(0, 63, 217, 255),
        [System.Drawing.Drawing2D.LinearGradientMode]::Vertical)
    # reverse so glow fades upward from the bottom edge
    $band.LinearColors = @(
        [System.Drawing.Color]::FromArgb(0, 63, 217, 255),
        [System.Drawing.Color]::FromArgb(60, 63, 217, 255))
    $g.FillRectangle($band, $bandRect)
    $band.Dispose()

    # --- chevron mark: two angled bars meeting at an apex -------------------
    # Geometry is defined in a unit space then scaled/padded into pixels.
    $inset = $Size * (0.16 + $Pad)
    $span  = $Size - (2 * $inset)

    function UnitPt([double]$ux, [double]$uy) {
        New-Object System.Drawing.PointF(
            ([float]($inset + $ux * $span)),
            ([float]($inset + $uy * $span)))
    }

    # Left bar of the chevron (apex top-center, foot bottom-left)
    $leftBar = @(
        (UnitPt 0.50 0.06), (UnitPt 0.635 0.06),
        (UnitPt 0.27 0.94), (UnitPt 0.135 0.94)
    )
    # Right bar (apex top-center, foot bottom-right)
    $rightBar = @(
        (UnitPt 0.50 0.06), (UnitPt 0.635 0.06),
        (UnitPt 0.865 0.94), (UnitPt 0.73 0.94)
    )
    # Cross-bar accent (the "A" tick), floating low between the legs
    $tick = @(
        (UnitPt 0.355 0.66), (UnitPt 0.645 0.66),
        (UnitPt 0.695 0.78), (UnitPt 0.305 0.78)
    )

    # Fake bloom: draw enlarged translucent copies beneath the crisp mark.
    $center = New-Object System.Drawing.PointF(($Size / 2.0), ($Size / 2.0))
    function Draw-Glow($points, $argb, [double]$scale) {
        $glowPts = foreach ($p in $points) {
            New-Object System.Drawing.PointF(
                ([float]($center.X + ($p.X - $center.X) * $scale)),
                ([float]($center.Y + ($p.Y - $center.Y) * $scale)))
        }
        $brush = New-Object System.Drawing.SolidBrush($argb)
        $g.FillPolygon($brush, [System.Drawing.PointF[]]$glowPts)
        $brush.Dispose()
    }

    $cyanGlow   = [System.Drawing.Color]::FromArgb(28, 63, 217, 255)
    $violetGlow = [System.Drawing.Color]::FromArgb(28, 168, 85, 255)
    foreach ($s in 1.16, 1.09, 1.04) {
        Draw-Glow $leftBar  $cyanGlow   $s
        Draw-Glow $rightBar $violetGlow $s
        Draw-Glow $tick     $cyanGlow   $s
    }

    # Crisp bars with a cyan → violet gradient sweep
    $markRect = New-Object System.Drawing.RectangleF(
        ([float]$inset), ([float]$inset), ([float]$span), ([float]$span))
    $markBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $markRect,
        [System.Drawing.Color]::FromArgb(255, 99, 230, 255),
        [System.Drawing.Color]::FromArgb(255, 178, 102, 255),
        [System.Drawing.Drawing2D.LinearGradientMode]::ForwardDiagonal)
    $g.FillPolygon($markBrush, [System.Drawing.PointF[]]$leftBar)
    $g.FillPolygon($markBrush, [System.Drawing.PointF[]]$rightBar)
    $g.FillPolygon($markBrush, [System.Drawing.PointF[]]$tick)
    $markBrush.Dispose()

    # Hot white core line along the left bar's inner edge for specular pop
    $pen = New-Object System.Drawing.Pen(
        [System.Drawing.Color]::FromArgb(150, 240, 250, 255),
        [float]([Math]::Max(1.0, $Size * 0.008)))
    $g.DrawLine($pen, (UnitPt 0.55 0.10), (UnitPt 0.22 0.92))
    $pen.Dispose()

    $g.Dispose()
    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    Write-Host "wrote $OutPath ($Size x $Size)"
}

$iconDir = Join-Path (Get-Location) 'icons'
New-Item -ItemType Directory -Force $iconDir | Out-Null

New-ArcadeIcon -Size 192 -OutPath (Join-Path $iconDir 'icon-192.png')
New-ArcadeIcon -Size 512 -OutPath (Join-Path $iconDir 'icon-512.png')
# Maskable: the OS may crop to a circle — pad the mark into the safe zone.
New-ArcadeIcon -Size 512 -OutPath (Join-Path $iconDir 'icon-maskable-512.png') -Pad 0.10
