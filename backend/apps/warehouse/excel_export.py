from __future__ import annotations

from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from .models import Pallet

HEADER = [
    "الموقع",
    "اسم المادة",
    "الباج",
    "الكمية",
    "تاريخ الانتهاء",
]

COLUMN_WIDTHS = [16, 32, 16, 12, 16]


def inventory_rows() -> list[list]:
    rows: list[list] = [HEADER]
    pallets = Pallet.objects.order_by(
        "row_code", "position_number", "level_number"
    )
    for pallet in pallets:
        rows.append(
            [
                pallet.location_code or "",
                pallet.item_name,
                pallet.batch_code or "",
                float(pallet.quantity) if pallet.quantity is not None else None,
                pallet.expiry_date,
            ]
        )
    return rows


def build_inventory_workbook() -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "المخزون"
    sheet.sheet_view.rightToLeft = True

    rows = inventory_rows()
    for row in rows:
        sheet.append(row)

    header_font = Font(bold=True, color="FFFFFF")
    header_fill = PatternFill("solid", fgColor="2F5597")
    header_alignment = Alignment(horizontal="center", vertical="center")
    for cell in sheet[1]:
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = header_alignment

    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions

    for index, width in enumerate(COLUMN_WIDTHS, start=1):
        sheet.column_dimensions[get_column_letter(index)].width = width

    for row in sheet.iter_rows(min_row=2, max_col=len(HEADER)):
        for cell in row:
            cell.alignment = Alignment(vertical="center")

    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()
