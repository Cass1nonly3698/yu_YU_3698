'use strict';
const strokes={
 // Lucide Image, Gift, Audio Lines and Map Pin. ISC, see LUCIDE-LICENSE.txt.
 album:'<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
 gift:'<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8M12 8v13M12 8H7.5A2.5 2.5 0 1 1 10 5.5L12 8Zm0 0h4.5A2.5 2.5 0 1 0 14 5.5L12 8Z"/>',
 audioLines:'<path d="M2 10v3m4-7v11m4-14v18m4-13v7m4-10v13m4-8v3"/>',
 mapPin:'<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 1 1 16 0"/><circle cx="12" cy="10" r="3"/>',
 voice:'<path d="M4 10v4m4-7v10m4-14v18m4-14v10m4-8v6"/>',
 place:'<path d="M19.5 10c0 5-7.5 11-7.5 11s-7.5-6-7.5-11a7.5 7.5 0 0 1 15 0Z"/><circle cx="12" cy="10" r="2.5"/>',
 pin:'<path d="m9 3 9 4-2 2-1 4 2 3-1 1-6-3-3 7m2-8-4-2 1-2 4-1 2-4z"/>',
 back:'<path d="m14.5 5-7 7 7 7"/>',right:'<path d="m9 6 6 6-6 6"/>',down:'<path d="M12 4v15m-6-6 6 6 6-6"/>',
 messages:'<path d="M20 12.1a8.4 8.4 0 0 0-8.7-8.2 8.4 8.4 0 0 0-8.5 8.2c0 2 .7 3.8 2 5.2L4 21l4.2-1.7a9 9 0 0 0 3.1.6c5 0 8.7-3.4 8.7-7.8Z"/><path d="M7.7 11.6h.1m3.8 0h.1m3.8 0h.1" stroke-width="2.5"/>',
 // Lucide Aperture, ISC. See LUCIDE-LICENSE.txt.
 moments:'<circle cx="12" cy="12" r="10"/><path d="m14.31 8 5.74 9.94 M9.69 8h11.48 M7.38 12l5.74-9.94 M9.69 16 3.95 6.06 M14.31 16H2.83 M16.62 12l-5.74 9.94"/>',
 me:'<circle cx="12" cy="8" r="3.8"/><path d="M4.2 20c.7-3.9 3.3-6 7.8-6s7 2.1 7.8 6"/>',
 sync:'<path d="M20 8a8 8 0 0 0-13.6-2M20 3.5V8h-4.6M4 16a8 8 0 0 0 13.6 2M4 20.5V16h4.6"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.3"/><path d="m15.3 15.3 4.7 4.7"/>',
 more:'<circle cx="12" cy="12" r="8.6"/><path d="M8 12h8m-4-4v8"/>',
 smile:'<circle cx="12" cy="12" r="8.6"/><path d="M8 14.3q4 4.3 8 0m-7.5-4.5h.2m6.5 0h.2"/>',
 bell:'<path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5l-2 3Zm5.5 2.3q1.5 2 3 0"/>',
 leaf:'<path d="M4 18C3 10 8 4 20 4c0 9-4 15-13 14m-3 3L15 10"/>',
 wallet:'<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M4 6l12-3v3m5 5h-6v4h6"/>',
 archive:'<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v12h14V8m-9 4h4"/>',
 sliders:'<path d="M4 7h6m4 0h6M4 17h10m4 0h2"/><circle cx="12" cy="7" r="2"/><circle cx="16" cy="17" r="2"/>',
 dots:'<path d="M4 12h.1m7.8 0h.1m7.8 0h.1" stroke-width="3"/>',
 clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 6.8v5.4l3.8 2.1"/>',
 pen:'<path d="m4 16 11.7-11.7 4 4L8 20l-5 1zM14 6l4 4"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
 wave:'<path d="M2 9q3-3 6 0t6 0 6 0M2 15q3-3 6 0t6 0 6 0"/>',
 heart:'<path d="M12 20 4.5 13C-2 6.5 7 .5 12 7c5-6.5 14-.5 7.5 6Z"/>'
};
function icon(k){return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+strokes[k]+'</svg>'}
