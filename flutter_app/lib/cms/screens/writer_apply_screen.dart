import 'package:flutter/material.dart';
import '../models/cms_models.dart';
import '../services/cms_api_service.dart';

class WriterApplyTabView extends StatefulWidget {
  final CmsApiService cmsApi;
  final VoidCallback onRoleChanged;

  const WriterApplyTabView({
    super.key,
    required this.cmsApi,
    required this.onRoleChanged,
  });

  @override
  State<WriterApplyTabView> createState() => _WriterApplyTabViewState();
}

class _WriterApplyTabViewState extends State<WriterApplyTabView> {
  bool _loading = true;
  bool _submitting = false;
  String? _error;
  String? _notice;
  WriterApplicationState? _state;

  final _formKey = GlobalKey<FormState>();
  final _fullNameCtrl = TextEditingController();
  final _phoneCtrl = TextEditingController();
  final _locationCtrl = TextEditingController();
  final _experienceCtrl = TextEditingController();
  final _samplesCtrl = TextEditingController();
  String _articlesPerWeek = '3-5';
  String _workingHours = '2-4 hours/day';
  String _employmentType = 'Freelance';

  @override
  void initState() {
    super.initState();
    _loadState();
  }

  @override
  void dispose() {
    _fullNameCtrl.dispose();
    _phoneCtrl.dispose();
    _locationCtrl.dispose();
    _experienceCtrl.dispose();
    _samplesCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadState() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final state = await widget.cmsApi.getWriterApplyState();
      if (!mounted) return;
      final app = state.application;
      if (_fullNameCtrl.text.isEmpty && (app['full_name'] ?? '').isNotEmpty) {
        _fullNameCtrl.text = app['full_name']!;
      }
      if (_phoneCtrl.text.isEmpty && (app['phone'] ?? '').isNotEmpty) {
        _phoneCtrl.text = app['phone']!;
      }
      if (_locationCtrl.text.isEmpty && (app['location'] ?? '').isNotEmpty) {
        _locationCtrl.text = app['location']!;
      }
      if (_experienceCtrl.text.isEmpty && (app['experience'] ?? '').isNotEmpty) {
        _experienceCtrl.text = app['experience']!;
      }
      if (_samplesCtrl.text.isEmpty && (app['samples'] ?? '').isNotEmpty) {
        _samplesCtrl.text = app['samples']!;
      }
      setState(() => _state = state);
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() {
      _submitting = true;
      _error = null;
      _notice = null;
    });
    try {
      final msg = await widget.cmsApi.submitWriterApplication(
        fullName: _fullNameCtrl.text,
        phone: _phoneCtrl.text,
        location: _locationCtrl.text,
        articlesPerWeek: _articlesPerWeek,
        workingHours: _workingHours,
        employmentType: _employmentType,
        experience: _experienceCtrl.text,
        samples: _samplesCtrl.text,
      );
      if (!mounted) return;
      setState(() => _notice = msg);
      await _loadState();
      widget.onRoleChanged();
    } catch (e) {
      if (mounted) {
        setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }

    final state = _state;
    const brandGold = Color(0xFFD1881F);

    int? daysRemaining;
    if (state?.rejectionExpires != null) {
      final nowSec = DateTime.now().millisecondsSinceEpoch ~/ 1000;
      if (state!.rejectionExpires! > nowSec) {
        daysRemaining = ((state.rejectionExpires! - nowSec) / 86400).ceil();
      }
    }

    return RefreshIndicator(
      onRefresh: () async {
        await _loadState();
        widget.onRoleChanged();
      },
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: ListTile(
              leading: const CircleAvatar(
                backgroundColor: brandGold,
                child: Icon(Icons.assignment_ind, color: Color(0xFF0F172A)),
              ),
              title: const Text(
                'Apply to Become a Content Writer',
                style: TextStyle(fontWeight: FontWeight.w800),
              ),
              subtitle: Text(
                'Current Role: ${state != null ? formatCmsRoleLabel(state.role) : "Subscriber"} · Status: ${state?.cwmWriterStatus ?? "none"}',
              ),
              trailing: IconButton(
                tooltip: 'Refresh Status',
                icon: const Icon(Icons.refresh),
                onPressed: () async {
                  await _loadState();
                  widget.onRoleChanged();
                },
              ),
            ),
          ),
          const SizedBox(height: 12),
          if (_error != null)
            Card(
              color: Colors.red.shade50,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Text(_error!, style: TextStyle(color: Colors.red.shade900)),
              ),
            ),
          if (_notice != null)
            Card(
              color: Colors.green.shade50,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Text(_notice!, style: TextStyle(color: Colors.green.shade900)),
              ),
            ),
          if (state != null && state.cwmUserStatus == 'suspended')
            Card(
              color: Colors.red.shade50,
              child: const Padding(
                padding: EdgeInsets.all(16),
                child: Text(
                  'Your account is currently suspended under Content Writer Manager rules and cannot submit a writer application.',
                  style: TextStyle(color: Color(0xFF991B1B), fontWeight: FontWeight.w600),
                ),
              ),
            )
          else if (state != null && state.cwmWriterStatus == 'pending')
            Card(
              color: Colors.amber.shade50,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Application Pending Review',
                      style: TextStyle(fontWeight: FontWeight.w800, color: Color(0xFF92400E)),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'An Administrator or Content Writer Manager is reviewing your submission in Content Writer Manager.',
                    ),
                    if ((state.application['application_date'] ?? '').isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Text('Submitted on: ${state.application['application_date']}'),
                    ],
                  ],
                ),
              ),
            )
          else if (state != null && state.cwmWriterStatus == 'approved')
            Card(
              color: Colors.green.shade50,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Writer Application Approved',
                      style: TextStyle(fontWeight: FontWeight.w800, color: Color(0xFF166534)),
                    ),
                    const SizedBox(height: 6),
                    Text(state.approvalNote?.isNotEmpty == true
                        ? state.approvalNote!
                        : 'Your account is approved for writing articles in Shiva Blog CMS.'),
                  ],
                ),
              ),
            )
          else ...[
            if (state != null && state.cwmWriterStatus == 'rejected')
              Card(
                color: Colors.red.shade50,
                margin: const EdgeInsets.only(bottom: 12),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        state.rejectionType == 'permanent'
                            ? 'Application Permanently Rejected'
                            : 'Application Rejected',
                        style: TextStyle(fontWeight: FontWeight.w800, color: Colors.red.shade900),
                      ),
                      if (state.rejectionReason?.isNotEmpty == true) ...[
                        const SizedBox(height: 4),
                        Text('Reason: ${state.rejectionReason}'),
                      ],
                      if (daysRemaining != null) ...[
                        const SizedBox(height: 4),
                        Text('You can re-apply after $daysRemaining day(s).'),
                      ],
                    ],
                  ),
                ),
              ),
            if (state == null || state.canApply)
              Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    TextFormField(
                      controller: _fullNameCtrl,
                      decoration: const InputDecoration(labelText: 'Full Name *', border: OutlineInputBorder()),
                      validator: (v) => (v ?? '').trim().isEmpty ? 'Full name is required.' : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _phoneCtrl,
                      keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(labelText: 'Phone Number *', border: OutlineInputBorder()),
                      validator: (v) => (v ?? '').trim().isEmpty ? 'Phone number is required.' : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _locationCtrl,
                      decoration: const InputDecoration(labelText: 'Location (City / District) *', border: OutlineInputBorder()),
                      validator: (v) => (v ?? '').trim().isEmpty ? 'Location is required.' : null,
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      value: _articlesPerWeek,
                      decoration: const InputDecoration(labelText: 'Articles per Week', border: OutlineInputBorder()),
                      items: const [
                        DropdownMenuItem(value: '1-2', child: Text('1-2 articles / week')),
                        DropdownMenuItem(value: '3-5', child: Text('3-5 articles / week')),
                        DropdownMenuItem(value: '5-10', child: Text('5-10 articles / week')),
                        DropdownMenuItem(value: '10+', child: Text('10+ articles / week')),
                      ],
                      onChanged: (v) => setState(() => _articlesPerWeek = v ?? '3-5'),
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      value: _workingHours,
                      decoration: const InputDecoration(labelText: 'Daily Working Hours', border: OutlineInputBorder()),
                      items: const [
                        DropdownMenuItem(value: '1-2 hours/day', child: Text('1-2 hours/day')),
                        DropdownMenuItem(value: '2-4 hours/day', child: Text('2-4 hours/day')),
                        DropdownMenuItem(value: '4-6 hours/day', child: Text('4-6 hours/day')),
                        DropdownMenuItem(value: 'Full-time', child: Text('Full-time')),
                      ],
                      onChanged: (v) => setState(() => _workingHours = v ?? '2-4 hours/day'),
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      value: _employmentType,
                      decoration: const InputDecoration(labelText: 'Employment Type', border: OutlineInputBorder()),
                      items: const [
                        DropdownMenuItem(value: 'Freelance', child: Text('Freelance')),
                        DropdownMenuItem(value: 'Part-time', child: Text('Part-time')),
                        DropdownMenuItem(value: 'Full-time', child: Text('Full-time')),
                      ],
                      onChanged: (v) => setState(() => _employmentType = v ?? 'Freelance'),
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _experienceCtrl,
                      maxLines: 3,
                      decoration: const InputDecoration(
                        labelText: 'Writing Experience & Topics *',
                        border: OutlineInputBorder(),
                      ),
                      validator: (v) => (v ?? '').trim().isEmpty ? 'Experience details are required.' : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _samplesCtrl,
                      maxLines: 2,
                      decoration: const InputDecoration(
                        labelText: 'Sample Article Links (Optional)',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 16),
                    FilledButton.icon(
                      onPressed: _submitting ? null : _submit,
                      style: FilledButton.styleFrom(
                        backgroundColor: brandGold,
                        foregroundColor: const Color(0xFF0F172A),
                        minimumSize: const Size.fromHeight(48),
                      ),
                      icon: const Icon(Icons.send),
                      label: Text(_submitting ? 'Submitting...' : 'Submit Writer Application'),
                    ),
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }
}
