// Prices and orders share these pictures. Each fills a 100 by 100 square.
const ink = "#4a271b";
const cream = "#fff9df";
const sea = "#008b8c";
const capRed = "#f5280f";

function paint(context: CanvasRenderingContext2D, colour: string) {
    context.fillStyle = colour;
    context.fill();
    context.strokeStyle = ink;
    context.lineWidth = 5;
    context.lineJoin = "round";
    context.stroke();
}

export function drawLime(context: CanvasRenderingContext2D) {
    context.save();
    context.beginPath();
    context.moveTo(50, 31);
    context.quadraticCurveTo(54, 5, 89, 7);
    context.quadraticCurveTo(83, 38, 50, 31);
    paint(context, "#37b64b");
    context.beginPath();
    context.ellipse(47, 57, 41, 34, -0.53, 0, Math.PI * 2);
    paint(context, "#bded28");
    context.fillStyle = "#85c61d";
    context.beginPath();
    context.moveTo(14, 72);
    context.quadraticCurveTo(63, 84, 81, 40);
    context.bezierCurveTo(89, 75, 37, 108, 14, 72);
    context.fill();
    context.fillStyle = cream;
    context.beginPath();
    context.ellipse(32, 44, 11, 5, -0.67, 0, Math.PI * 2);
    context.fill();
    context.restore();
}

export function drawOrange(context: CanvasRenderingContext2D) {
    context.save();
    context.beginPath();
    context.arc(48, 56, 37, 0, Math.PI * 2);
    paint(context, "#ff8f12");
    context.fillStyle = "#e85f08";
    context.beginPath();
    context.arc(48, 56, 33.5, 0.05, Math.PI * 0.92);
    context.quadraticCurveTo(52, 86, 81.5, 57);
    context.fill();
    context.fillStyle = cream;
    context.beginPath();
    context.ellipse(32, 42, 11, 6, -0.75, 0, Math.PI * 2);
    context.fill();
    // One broad leaf hangs level. The lime's narrow leaf points upward.
    context.beginPath();
    context.moveTo(46, 24);
    context.bezierCurveTo(54, 0, 82, 2, 95, 20);
    context.bezierCurveTo(82, 35, 60, 36, 46, 24);
    paint(context, "#37b64b");
    context.beginPath();
    context.moveTo(46, 30);
    context.quadraticCurveTo(46, 20, 40, 13);
    context.lineWidth = 7;
    context.lineCap = "round";
    context.stroke();
    context.restore();
}

export function drawBottle(context: CanvasRenderingContext2D) {
    context.save();
    context.beginPath();
    context.moveTo(35, 16);
    context.lineTo(35, 26);
    context.bezierCurveTo(35, 36, 21, 35, 21, 51);
    context.lineTo(21, 83);
    context.quadraticCurveTo(21, 95, 50, 95);
    context.quadraticCurveTo(79, 95, 79, 83);
    context.lineTo(79, 51);
    context.bezierCurveTo(79, 35, 65, 36, 65, 26);
    context.lineTo(65, 16);
    context.closePath();
    paint(context, cream);
    context.fillStyle = "#ffbf12";
    context.beginPath();
    context.roundRect(27, 43, 46, 46, 8);
    context.fill();
    context.fillStyle = "#ffe53f";
    context.beginPath();
    context.ellipse(50, 47, 22, 5, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = cream;
    context.fillRect(33, 52, 7, 25);
    context.beginPath();
    context.roundRect(25, 3, 50, 20, 6);
    paint(context, capRed);
    context.restore();
}

export function drawTill(context: CanvasRenderingContext2D) {
    context.save();
    context.beginPath();
    context.roundRect(20, 7, 60, 35, 7);
    paint(context, sea);
    context.fillStyle = cream;
    context.fillRect(32, 17, 36, 12);
    context.beginPath();
    context.moveTo(22, 40);
    context.lineTo(78, 40);
    context.lineTo(93, 73);
    context.lineTo(7, 73);
    context.closePath();
    paint(context, cream);
    context.fillStyle = ink;
    for (const x of [25, 44, 63]) context.fillRect(x, 50, 12, 10);
    context.beginPath();
    context.roundRect(6, 69, 88, 24, 6);
    paint(context, "#fa5845");
    context.fillStyle = cream;
    context.fillRect(35, 77, 30, 6);
    context.restore();
}

export function drawPop(context: CanvasRenderingContext2D) {
    context.save();
    context.translate(50, 50);
    context.rotate(0.36);
    context.beginPath();
    context.roundRect(-7, 14, 14, 34, 7);
    paint(context, "#ffbd54");
    context.beginPath();
    context.roundRect(-28, -47, 56, 71, [25, 25, 9, 9]);
    paint(context, "#b9f035");
    context.clip();
    context.fillStyle = cream;
    context.fill(new Path2D("M-28 -9L28 -25V24H-28Z"));
    context.fillStyle = "#46d8e4";
    context.fill(new Path2D("M-28 8L28 -8V24H-28Z"));
    context.fillStyle = cream;
    context.beginPath();
    context.ellipse(-10, -32, 4, 8, 0.4, 0, Math.PI * 2);
    context.fill();
    context.restore();
}
