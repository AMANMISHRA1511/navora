import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

typedef RowData = Map<String, dynamic>;

class ApiFailure implements Exception {
  const ApiFailure(this.status, this.message);

  final int status;
  final String message;

  @override
  String toString() => message;
}

class NavoraApi {
  NavoraApi(this.base, {http.Client? client})
    : _client = client ?? http.Client();

  final Uri base;
  final http.Client _client;
  final _storage = const FlutterSecureStorage();
  String? _session;

  static Uri parseBase(String value, {required bool release}) {
    final uri = Uri.tryParse(value);
    final devHosts = {'10.0.2.2', '127.0.0.1', 'localhost'};
    if (uri == null ||
        uri.host.isEmpty ||
        uri.userInfo.isNotEmpty ||
        uri.hasQuery ||
        uri.hasFragment ||
        (uri.path.isNotEmpty && uri.path != '/') ||
        (uri.scheme != 'https' &&
            (release ||
                uri.scheme != 'http' ||
                !devHosts.contains(uri.host)))) {
      throw const FormatException('Set NAVORA_BASE_URL to your HTTPS website.');
    }
    return uri;
  }

  factory NavoraApi.configured() => NavoraApi(
    parseBase(
      const String.fromEnvironment(
        'NAVORA_BASE_URL',
        defaultValue: 'http://10.0.2.2:3000',
      ),
      release: kReleaseMode,
    ),
  );

  String get _cookieKey => 'navora-session:${base.origin}';

  Future<void> restore() async {
    _session = await _storage.read(key: _cookieKey);
  }

  Future<void> forget() async {
    _session = null;
    await _storage.delete(key: _cookieKey);
  }

  Uri website(String path) => base.resolve('/$path');

  Future<dynamic> get(String path) => _request(path);
  Future<dynamic> post(String path, RowData body) => _request(path, body: body);

  Future<dynamic> _request(String path, {RowData? body}) async {
    final request = http.Request(
      body == null ? 'GET' : 'POST',
      base.resolve('/backend/$path'),
    )..followRedirects = false;
    request.headers['Accept'] = 'application/json';
    request.headers['X-Aurevia-Client'] = '1';
    if (_session case final session?) request.headers['Cookie'] = session;
    if (body != null) {
      request.headers['Content-Type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final response = await http.Response.fromStream(
      await _client.send(request).timeout(const Duration(seconds: 15)),
    ).timeout(const Duration(seconds: 15));
    final dynamic data;
    try {
      data = jsonDecode(utf8.decode(response.bodyBytes));
    } on FormatException {
      throw ApiFailure(response.statusCode, 'The website is unavailable.');
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final detail = data is Map ? data['message'] : null;
      throw ApiFailure(
        response.statusCode,
        detail is String ? detail : 'Request failed. Try again.',
      );
    }
    final session = RegExp(
      r'^(?:__Host-aurevia|aurevia_session)=[a-zA-Z0-9_-]{43}(?:;|$)',
    ).stringMatch(response.headers['set-cookie'] ?? '');
    if (session != null) {
      _session = session.replaceFirst(RegExp(r';$'), '');
      await _storage.write(key: _cookieKey, value: _session);
    }
    return data;
  }
}

List<RowData> rows(dynamic value) =>
    value is List ? value.whereType<RowData>().toList() : [];
