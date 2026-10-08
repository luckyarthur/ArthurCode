import CryptoKit
import Foundation

/// Shadowsocks over TCP.
///
/// There is no handshake and no reply to wait for: the client sends its salt,
/// then the target address as the first encrypted chunk, then payload. Failure
/// only ever shows up later, as a decryption error — which is the protocol's
/// whole design goal, and the reason a wrong password looks like a hang.
struct ShadowsocksOutbound: Outbound {
    let server: ProxyServer

    func connect(to target: NetTarget, settings: GeneralSettings) async throws -> ProxyStream {
        let cipher = server.cipher
        let masterKey = ShadowsocksCrypto.masterKey(password: server.password, size: cipher.keySize)

        let transport = TCPStream(host: server.host, port: server.port, tls: nil,
                                  connectTimeout: settings.connectTimeout)
        try await transport.open()

        let salt = ShadowsocksCrypto.randomSalt(size: cipher.keySize)
        let sessionKey = ShadowsocksCrypto.sessionKey(masterKey: masterKey, salt: salt, size: cipher.keySize)

        let stream = ShadowsocksStream(transport: transport,
                                       cipher: cipher,
                                       masterKey: masterKey,
                                       sessionKey: sessionKey)
        try await stream.start(salt: salt, target: target)
        return stream
    }
}

actor ShadowsocksStream: ProxyStream {
    private let transport: TCPStream
    private var encoder: ShadowsocksEncoder
    private var decoder: ShadowsocksDecoder

    init(transport: TCPStream, cipher: ShadowsocksCipher, masterKey: Data, sessionKey: SymmetricKey) {
        self.transport = transport
        encoder = ShadowsocksEncoder(cipher: cipher, key: sessionKey)
        decoder = ShadowsocksDecoder(cipher: cipher, masterKey: masterKey)
    }

    /// Salt in the clear, then the target address as the first sealed chunk.
    func start(salt: Data, target: NetTarget) async throws {
        var opening = salt
        opening.append(try encoder.encode(SocksAddress.encode(target)))
        try await transport.write(opening)
    }

    func write(_ data: Data) async throws {
        guard !data.isEmpty else { return }
        try await transport.write(try encoder.encode(data))
    }

    /// A chunk may arrive split across packets, so keep pulling until the
    /// decoder can hand back at least one whole one.
    func read() async throws -> Data? {
        while true {
            guard let chunk = try await transport.read() else { return nil }
            let plaintext = try decoder.push(chunk)
            if !plaintext.isEmpty { return plaintext }
        }
    }

    func close() async {
        await transport.close()
    }
}
