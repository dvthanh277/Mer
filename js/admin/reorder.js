// Ô "Thứ tự" trong bảng quản lý: số thứ tự + cặp nút lên/xuống gọn
export function reorderCell(index, total) {
  return `<div class="reorder">
    <span class="ro-num">${index + 1}</span>
    <span class="ro-btns">
      <button type="button" data-up title="Đưa lên" aria-label="Đưa lên" ${index <= 0 ? "disabled" : ""}><i class='fa-solid fa-caret-up'></i></button>
      <button type="button" data-down title="Đưa xuống" aria-label="Đưa xuống" ${index >= total - 1 ? "disabled" : ""}><i class='fa-solid fa-caret-down'></i></button>
    </span>
  </div>`;
}
