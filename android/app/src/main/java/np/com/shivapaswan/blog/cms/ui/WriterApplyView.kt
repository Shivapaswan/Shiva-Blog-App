package np.com.shivapaswan.blog.cms.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.HourglassTop
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import np.com.shivapaswan.blog.cms.model.CmsUserProfile
import np.com.shivapaswan.blog.cms.model.WriterApplicationState
import np.com.shivapaswan.blog.cms.network.CmsRepository
import np.com.shivapaswan.blog.ui.theme.BrandGold
import np.com.shivapaswan.blog.ui.theme.BrandSlate

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun WriterApplyView(
    profile: CmsUserProfile,
    cmsRepo: CmsRepository,
    onApprovedRefresh: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<WriterApplicationState?>(null) }
    var loading by remember { mutableStateOf(true) }
    var submitting by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var infoMsg by remember { mutableStateOf<String?>(null) }

    var fullName by remember(profile.displayName) { mutableStateOf(profile.displayName) }
    var phone by remember { mutableStateOf("") }
    var location by remember { mutableStateOf("") }
    var articlesPerWeek by remember { mutableStateOf("2-3") }
    var workingHours by remember { mutableStateOf("Flexible (Part-time)") }
    var employmentType by remember { mutableStateOf("Freelance") }
    var experience by remember { mutableStateOf("") }
    var samples by remember { mutableStateOf("") }

    fun loadState() {
        scope.launch {
            loading = true
            errorMsg = null
            runCatching { cmsRepo.getWriterApplyState() }
                .onSuccess { res ->
                    state = res
                    if (res.cwmWriterStatus == "approved" || res.role.canAuthor) {
                        onApprovedRefresh()
                    }
                    res.application["full_name"]?.takeIf { it.isNotBlank() }?.let { fullName = it }
                    res.application["phone"]?.takeIf { it.isNotBlank() }?.let { phone = it }
                    res.application["location"]?.takeIf { it.isNotBlank() }?.let { location = it }
                    res.application["experience"]?.takeIf { it.isNotBlank() }?.let { experience = it }
                    res.application["samples"]?.takeIf { it.isNotBlank() }?.let { samples = it }
                }
                .onFailure { errorMsg = it.message ?: "Unable to load writer application status." }
            loading = false
        }
    }

    LaunchedEffect(profile.id) { loadState() }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Card(
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Default.EditNote, contentDescription = null, tint = MaterialTheme.colorScheme.onPrimaryContainer)
                    Text(
                        text = "Apply to Become a Content Writer",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                    )
                }
                Text(
                    text = "Subscriber accounts can apply here to unlock Nepali & English article publishing, media uploads, and editorial workflow tools once approved by an editor.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                )
            }
        }

        errorMsg?.let { err ->
            Card(colors = CardDefaults.cardColors(containerColor = Color(0xFF450A0A))) {
                Text(err, color = Color(0xFFFECACA), modifier = Modifier.padding(12.dp))
            }
        }
        infoMsg?.let { msg ->
            Card(colors = CardDefaults.cardColors(containerColor = Color(0xFF052E16))) {
                Text(msg, color = Color(0xFFBBF7D0), modifier = Modifier.padding(12.dp))
            }
        }

        if (loading && state == null) {
            CircularProgressIndicator(modifier = Modifier.align(Alignment.CenterHorizontally), color = BrandGold)
            return@Column
        }

        val current = state
        when (current?.cwmWriterStatus) {
            "pending" -> {
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Default.HourglassTop, contentDescription = null, tint = BrandGold)
                            Text("Application Under Review", fontWeight = FontWeight.Bold)
                        }
                        Text(
                            "Your writer application has been received and is waiting for Content Writer Manager approval.",
                            style = MaterialTheme.typography.bodySmall,
                        )
                        OutlinedButton(onClick = { loadState() }) {
                            Icon(Icons.Default.Refresh, contentDescription = null)
                            Spacer(modifier = Modifier.padding(horizontal = 4.dp))
                            Text("Check Approval Status")
                        }
                    }
                }
                return@Column
            }

            "approved" -> {
                Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFDCFCE7))) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Default.CheckCircle, contentDescription = null, tint = Color(0xFF166534))
                            Text("Writer Access Approved", fontWeight = FontWeight.Bold, color = Color(0xFF166534))
                        }
                        current.approvalNote?.let {
                            Text(it, style = MaterialTheme.typography.bodySmall, color = Color(0xFF166534))
                        }
                        Button(
                            onClick = onApprovedRefresh,
                            colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                        ) {
                            Text("Open CMS Studio", fontWeight = FontWeight.Bold)
                        }
                    }
                }
                return@Column
            }

            "rejected" -> {
                Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFFEF3C7))) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Default.Warning, contentDescription = null, tint = BrandSlate)
                            Text(
                                text = if (current.rejectionType == "permanent") {
                                    "Application Declined"
                                } else {
                                    "Application Needs Improvement"
                                },
                                fontWeight = FontWeight.Bold,
                                color = BrandSlate,
                            )
                        }
                        current.rejectionReason?.let {
                            Text("Reviewer note: $it", style = MaterialTheme.typography.bodySmall, color = BrandSlate)
                        }
                        if (!current.canApply && current.rejectionDays != null) {
                            Text(
                                "You can re-apply after ${current.rejectionDays} days cooldown.",
                                style = MaterialTheme.typography.bodySmall,
                                color = BrandSlate,
                            )
                        }
                    }
                }
                if (!current.canApply) return@Column
            }
        }

        if (current?.cwmUserStatus == "suspended") {
            Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFFEE2E2))) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text("Account Suspended", fontWeight = FontWeight.Bold, color = Color(0xFF991B1B))
                    Text(
                        "Contact Shiva Blog Editorial Administration regarding your account status.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color(0xFF991B1B),
                    )
                }
            }
            return@Column
        }

        Card(modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(Icons.Default.Info, contentDescription = null, tint = BrandGold)
                    Text("Writer Application Form", fontWeight = FontWeight.Bold)
                }

                OutlinedTextField(
                    value = fullName,
                    onValueChange = { fullName = it },
                    label = { Text("Full Name *") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = phone,
                    onValueChange = { phone = it },
                    label = { Text("Phone / WhatsApp Number *") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = location,
                    onValueChange = { location = it },
                    label = { Text("City / District *") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                Text("Articles Per Week", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("1-2", "2-3", "4-5", "Daily").forEach { opt ->
                        FilterChip(
                            selected = articlesPerWeek == opt,
                            onClick = { articlesPerWeek = opt },
                            label = { Text(opt) },
                        )
                    }
                }

                Text("Availability & Engagement", style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("Freelance", "Part-time", "Full-time").forEach { opt ->
                        FilterChip(
                            selected = employmentType == opt,
                            onClick = { employmentType = opt },
                            label = { Text(opt) },
                        )
                    }
                }

                OutlinedTextField(
                    value = workingHours,
                    onValueChange = { workingHours = it },
                    label = { Text("Preferred Working Hours") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                OutlinedTextField(
                    value = experience,
                    onValueChange = { experience = it },
                    label = { Text("Writing Experience & Beat (Nepali/English) *") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )

                OutlinedTextField(
                    value = samples,
                    onValueChange = { samples = it },
                    label = { Text("Sample Links or Topics You Cover") },
                    minLines = 2,
                    modifier = Modifier.fillMaxWidth(),
                )

                Button(
                    enabled = !submitting && fullName.isNotBlank() && phone.isNotBlank() && location.isNotBlank() && experience.isNotBlank(),
                    onClick = {
                        scope.launch {
                            submitting = true
                            errorMsg = null
                            infoMsg = null
                            runCatching {
                                cmsRepo.submitWriterApplication(
                                    fullName = fullName,
                                    phone = phone,
                                    location = location,
                                    articlesPerWeek = articlesPerWeek,
                                    workingHours = workingHours,
                                    employmentType = employmentType,
                                    experience = experience,
                                    samples = samples,
                                )
                            }.onSuccess { msg ->
                                infoMsg = msg
                                loadState()
                            }.onFailure {
                                errorMsg = it.message ?: "Unable to submit application."
                            }
                            submitting = false
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = BrandGold, contentColor = BrandSlate),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    if (submitting) {
                        CircularProgressIndicator(modifier = Modifier.height(18.dp), color = BrandSlate)
                    } else {
                        Text("Submit Writer Application", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}
