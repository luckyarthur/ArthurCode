import SwiftUI

/// The karaoke screen: lyrics up top, transport and mic down below.
struct SingView: View {
    let song: Song

    @StateObject private var engine = KaraokeEngine()
    @State private var recordMode = true
    @State private var showMicDeniedAlert = false
    @Environment(\.dismiss) private var dismiss

    private var isRunning: Bool { engine.phase == .playing || engine.phase == .paused }

    var body: some View {
        ZStack {
            BackdropView()
            VStack(spacing: 0) {
                header
                LyricsView(song: song, time: engine.time, isRunning: isRunning)
                    .frame(maxHeight: .infinity)
                controls
            }
        }
        .preferredColorScheme(.dark)
        .onAppear { engine.load(song) }
        .onDisappear { engine.teardown() }
        .onChange(of: engine.micStatus) { _, status in
            if status == .denied {
                recordMode = false
                showMicDeniedAlert = true
            }
        }
        .sheet(item: $engine.finishedTake) { take in
            TakeReviewView(take: take)
        }
        .alert("Microphone is off", isPresented: $showMicDeniedAlert) {
            Button("Open Settings") {
                if let url = URL(string: UIApplication.openSettingsURLString) {
                    UIApplication.shared.open(url)
                }
            }
            Button("Sing anyway", role: .cancel) {}
        } message: {
            Text("Sing needs the microphone to record your take. You can keep singing in practice mode without it.")
        }
    }

    // MARK: - Header

    private var header: some View {
        HStack(alignment: .center) {
            Button {
                dismiss()
            } label: {
                Image(systemName: "chevron.down")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(Palette.text)
                    .frame(width: 38, height: 38)
                    .background(Palette.surface, in: Circle())
            }

            Spacer()

            VStack(spacing: 2) {
                Text(song.title)
                    .font(.system(size: 16, weight: .bold, design: .rounded))
                    .foregroundStyle(Palette.text)
                Text(song.mood)
                    .font(.system(size: 11, weight: .medium, design: .rounded))
                    .foregroundStyle(Palette.textSecondary)
            }

            Spacer()

            Button {
                recordMode.toggle()
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: recordMode ? "mic.fill" : "music.note")
                        .font(.system(size: 11, weight: .bold))
                    Text(recordMode ? "Record" : "Practice")
                        .font(.system(size: 11, weight: .bold, design: .rounded))
                }
                .foregroundStyle(recordMode ? Palette.accent : Palette.textSecondary)
                .padding(.horizontal, 11)
                .frame(height: 38)
                .background(Palette.surface, in: Capsule())
            }
            .disabled(isRunning)
            .opacity(isRunning ? 0.4 : 1)
        }
        .padding(.horizontal, 18)
        .padding(.top, 10)
    }

    // MARK: - Controls

    private var controls: some View {
        VStack(spacing: 18) {
            progressBar

            HStack(spacing: 34) {
                secondaryButton(icon: "gobackward", label: "Restart") {
                    engine.restart()
                }
                .disabled(!isRunning)
                .opacity(isRunning ? 1 : 0.3)

                primaryButton

                secondaryButton(icon: engine.phase == .paused ? "play.fill" : "pause.fill",
                                label: engine.phase == .paused ? "Resume" : "Pause") {
                    engine.phase == .paused ? engine.resume() : engine.pause()
                }
                .disabled(!isRunning || engine.isRecording)
                .opacity(isRunning && !engine.isRecording ? 1 : 0.3)
            }

            Text(statusText)
                .font(.system(size: 12, weight: .medium, design: .rounded))
                .foregroundStyle(engine.isRecording ? Palette.accent : Palette.textSecondary)
                .animation(.easeInOut, value: statusText)
        }
        .padding(.horizontal, 22)
        .padding(.top, 18)
        .padding(.bottom, 26)
        .background(
            LinearGradient(colors: [.clear, Palette.background.opacity(0.85)],
                           startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea()
        )
    }

    private var progressBar: some View {
        VStack(spacing: 7) {
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule()
                        .fill(Palette.surfaceStrong)
                    Capsule()
                        .fill(Palette.accentGradient)
                        .frame(width: max(geo.size.width * engine.progress, 3))
                }
                .contentShape(Rectangle())
                .gesture(
                    DragGesture(minimumDistance: 0)
                        .onChanged { value in
                            guard isRunning, !engine.isRecording else { return }
                            let ratio = min(max(value.location.x / geo.size.width, 0), 1)
                            engine.seek(to: ratio * engine.duration)
                        }
                )
            }
            .frame(height: 6)

            HStack {
                Text(clockLabel(engine.time))
                Spacer()
                Text(clockLabel(engine.duration))
            }
            .font(.system(size: 11, weight: .medium, design: .monospaced))
            .foregroundStyle(Palette.textFaint)
        }
    }

    private var primaryButton: some View {
        Button {
            if isRunning {
                engine.finish()
            } else {
                engine.start(recording: recordMode)
            }
        } label: {
            ZStack {
                Circle()
                    .stroke(Palette.accent.opacity(0.5), lineWidth: 2)
                    .frame(width: 82, height: 82)
                    .scaleEffect(1 + CGFloat(engine.level) * 0.35)
                    .opacity(engine.isRecording ? 1 : 0)
                    .animation(.easeOut(duration: 0.12), value: engine.level)
                Circle()
                    .fill(Palette.accentGradient)
                    .frame(width: 76, height: 76)
                    .shadow(color: Palette.accent.opacity(0.45), radius: 18, y: 6)
                Image(systemName: isRunning ? "stop.fill" : (recordMode ? "mic.fill" : "play.fill"))
                    .font(.system(size: 27, weight: .bold))
                    .foregroundStyle(.white)
            }
        }
        .buttonStyle(.plain)
    }

    private func secondaryButton(icon: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 5) {
                Image(systemName: icon)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(Palette.text)
                    .frame(width: 46, height: 46)
                    .card(cornerRadius: 23)
                Text(label)
                    .font(.system(size: 10, weight: .medium, design: .rounded))
                    .foregroundStyle(Palette.textFaint)
            }
        }
        .buttonStyle(.plain)
    }

    private var statusText: String {
        switch engine.phase {
        case .playing where engine.isRecording: return "Recording your take…"
        case .playing: return "Practice mode — nothing is being recorded"
        case .paused: return "Paused"
        default: return recordMode ? "Your voice will be recorded over the backing track"
                                   : "Practice mode — sing along, nothing is saved"
        }
    }
}
