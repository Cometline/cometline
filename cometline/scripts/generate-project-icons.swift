import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

struct Output {
	let path: String
	let size: Int
	let radius: CGFloat
	/// How much of the canvas the artwork should fill, centered (1.0 = full bleed).
	let artworkScale: CGFloat
	/// Only Dock icons use a rounded paper background.
	let clipToRoundedRect: Bool
}

func fail(_ message: String) -> Never {
	fputs("error: \(message)\n", stderr)
	exit(1)
}

func run(_ executable: String, _ arguments: [String]) {
	let process = Process()
	process.executableURL = URL(fileURLWithPath: executable)
	process.arguments = arguments

	do {
		try process.run()
		process.waitUntilExit()
	} catch {
		fail("failed to run \(executable): \(error.localizedDescription)")
	}

	if process.terminationStatus != 0 {
		fail("\(executable) exited with status \(process.terminationStatus)")
	}
}

func commandPath(_ name: String) -> String? {
	let process = Process()
	process.executableURL = URL(fileURLWithPath: "/usr/bin/which")
	process.arguments = [name]

	let pipe = Pipe()
	process.standardOutput = pipe
	process.standardError = Pipe()

	try? process.run()
	process.waitUntilExit()

	guard process.terminationStatus == 0 else { return nil }
	let data = pipe.fileHandleForReading.readDataToEndOfFile()
	return String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines)
}

func centerCroppedSquare(from sourceImage: CGImage) -> CGImage? {
	let cropSize = min(sourceImage.width, sourceImage.height)
	let cropX = (sourceImage.width - cropSize) / 2
	let cropY = (sourceImage.height - cropSize) / 2
	return sourceImage.cropping(to: CGRect(x: cropX, y: cropY, width: cropSize, height: cropSize))
}

func writePNG(_ image: CGImage, to path: String) {
	let fileManager = FileManager.default
	let url = URL(fileURLWithPath: path)
	try? fileManager.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
	guard let destination = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
		fail("could not create destination for \(path)")
	}
	CGImageDestinationAddImage(destination, image, nil)
	guard CGImageDestinationFinalize(destination) else {
		fail("could not write \(path)")
	}
}

func renderOutput(_ output: Output, from cropped: CGImage, paper: Bool = false) {
	let colorSpace = CGColorSpaceCreateDeviceRGB()
	let bitmapInfo = CGImageAlphaInfo.premultipliedLast.rawValue

	guard let context = CGContext(
		data: nil,
		width: output.size,
		height: output.size,
		bitsPerComponent: 8,
		bytesPerRow: 0,
		space: colorSpace,
		bitmapInfo: bitmapInfo
	) else {
		fail("could not create context for \(output.path)")
	}

	let rect = CGRect(x: 0, y: 0, width: output.size, height: output.size)
	context.interpolationQuality = .high
	if output.clipToRoundedRect {
		let inset = CGFloat(output.size) * (1 - output.artworkScale) / 2
		let clipRect = output.artworkScale < 1.0 ? rect.insetBy(dx: inset, dy: inset) : rect
		let cornerRadius = output.artworkScale < 1.0 ? output.radius * output.artworkScale : output.radius
		context.addPath(
			CGPath(
				roundedRect: clipRect,
				cornerWidth: cornerRadius,
				cornerHeight: cornerRadius,
				transform: nil
			)
		)
		context.clip()
		if paper {
			context.setFillColor(CGColor(red: 0.98, green: 0.973, blue: 0.95, alpha: 1))
			context.fill(clipRect)
		}
		context.draw(cropped, in: clipRect)
	} else {
		let artworkSize = CGFloat(output.size) * output.artworkScale
		let artworkOffset = (CGFloat(output.size) - artworkSize) / 2
		let artworkRect = CGRect(
			x: artworkOffset,
			y: artworkOffset,
			width: artworkSize,
			height: artworkSize
		)
		context.draw(cropped, in: artworkRect)
	}

	guard let image = context.makeImage() else {
		fail("could not render \(output.path)")
	}
	writePNG(image, to: output.path)
}

func generateIcns(from iconPng: String) {
	guard let sips = commandPath("sips"), let iconutil = commandPath("iconutil") else {
		fail("sips and iconutil are required to generate buildResources/icon.icns")
	}

	let fileManager = FileManager.default
	let iconset = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("cometline.iconset")
	try? fileManager.removeItem(at: iconset)
	try? fileManager.createDirectory(at: iconset, withIntermediateDirectories: true)

	let iconSizes = [
		("icon_16x16.png", 16),
		("icon_16x16@2x.png", 32),
		("icon_32x32.png", 32),
		("icon_32x32@2x.png", 64),
		("icon_128x128.png", 128),
		("icon_128x128@2x.png", 256),
		("icon_256x256.png", 256),
		("icon_256x256@2x.png", 512),
		("icon_512x512.png", 512)
	]

	for (name, size) in iconSizes {
		run(sips, ["-z", String(size), String(size), iconPng, "--out", iconset.appendingPathComponent(name).path])
	}

	try? fileManager.copyItem(atPath: iconPng, toPath: iconset.appendingPathComponent("icon_512x512@2x.png").path)
	run(iconutil, ["-c", "icns", iconset.path, "-o", "buildResources/icon.icns"])
}

let cliArgs = Array(CommandLine.arguments.dropFirst())
if cliArgs.first == "persona" {
	guard cliArgs.count >= 3 else {
		fail("usage: generate-project-icons.swift persona <source-image> <output-app-icon.png>")
	}
	let sourcePath = cliArgs[1]
	let outputPath = cliArgs[2]
	guard FileManager.default.fileExists(atPath: sourcePath) else {
		fail("source image not found: \(sourcePath)")
	}
	guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: sourcePath) as CFURL, nil),
		let sourceImage = CGImageSourceCreateImageAtIndex(source, 0, nil),
		let cropped = centerCroppedSquare(from: sourceImage)
	else {
		fail("could not read or crop \(sourcePath)")
	}
	let personaDockOutput = Output(
		path: outputPath,
		size: 1024,
		radius: 224,
		artworkScale: 0.8125,
		clipToRoundedRect: true
	)
	renderOutput(personaDockOutput, from: cropped)
	print("Generated persona app icon at \(outputPath).")
	exit(0)
}

guard cliArgs.isEmpty || cliArgs == ["app"] else {
	fail("expected app or persona <source-image> <output-app-icon.png>")
}

let orbPath = "../static/orb-face.png"
guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: orbPath) as CFURL, nil),
	let orb = CGImageSourceCreateImageAtIndex(source, 0, nil)
else {
	fail("could not load \(orbPath)")
}
for path in ["static/app_icon.png", "buildResources/icon.png"] {
	let dock = Output(path: path, size: 1024, radius: 224, artworkScale: 0.8125, clipToRoundedRect: true)
	renderOutput(dock, from: orb, paper: true)
}
generateIcns(from: "buildResources/icon.png")
for (path, size) in [("buildResources/trayIcon.png", 16), ("buildResources/trayIcon@2x.png", 32)] {
	let tray = Output(path: path, size: size, radius: 0, artworkScale: 1, clipToRoundedRect: false)
	renderOutput(tray, from: orb)
}

// macOS template images use alpha only. Knock the white eyes out of the silhouette.
let size = 44
guard let mask = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
	bytesPerRow: size * 4, space: CGColorSpaceCreateDeviceRGB(),
	bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue),
	let bytes = mask.data?.assumingMemoryBound(to: UInt8.self)
else { fail("could not create a tray template") }
mask.interpolationQuality = .high
mask.draw(orb, in: CGRect(x: 0, y: 0, width: size, height: size))
for i in stride(from: 0, to: size * size * 4, by: 4) {
	// Premultiplied red is low in cobalt and equal to alpha in white.
	bytes[i + 3] = UInt8(clamping: (Int(bytes[i + 3]) - Int(bytes[i])) * 255 / 215)
	bytes[i] = 0
	bytes[i + 1] = 0
	bytes[i + 2] = 0
}
guard let template = mask.makeImage() else { fail("could not render a tray template") }
writePNG(template, to: "buildResources/trayTemplate.png")
